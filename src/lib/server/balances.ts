import { and, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { parsers, statements, transactions } from "@/db/schema";
import { fingerprint } from "@/lib/dedup";
import { PublicError } from "@/lib/errors";
import { applyParserSpec } from "@/lib/parser/apply";
import { parserSpecSchema } from "@/lib/parser/spec";
import { balancesFromRows, reconcileAccount, type AccountReconciliation, type BalanceRow } from "@/lib/reconcile";
import { chunks } from "@/lib/server/statements";

/** Largest balance accepted from the UI: one billion in cents, either sign. */
export const MAX_BALANCE_CENTS = 100_000_000_000;

export type StatementBalances = {
  openingCents: number | null;
  closingCents: number | null;
  source: string | null;
};

/**
 * Fills a statement's balances from its file's balance column after an
 * import, only when none are stored yet and the column is consistent.
 */
export function autofillStatementBalances(statementId: string, rows: readonly BalanceRow[]): StatementBalances {
  const db = getDb();
  const found = balancesFromRows(rows);
  if (found) {
    db.update(statements)
      .set({ openingBalanceCents: found.openingCents, closingBalanceCents: found.closingCents, balanceSource: "file" })
      .where(
        and(
          eq(statements.id, statementId),
          isNull(statements.openingBalanceCents),
          isNull(statements.closingBalanceCents),
        ),
      )
      .run();
  }
  const row = db
    .select({
      openingCents: statements.openingBalanceCents,
      closingCents: statements.closingBalanceCents,
      source: statements.balanceSource,
    })
    .from(statements)
    .where(eq(statements.id, statementId))
    .get();
  return row ?? { openingCents: null, closingCents: null, source: null };
}

/** Sets or clears a statement's opening and closing balances, as typed by the owner. */
export function setStatementBalances(
  statementId: string,
  input: { openingCents: number | null; closingCents: number | null },
): StatementBalances {
  for (const value of [input.openingCents, input.closingCents]) {
    if (value !== null && (!Number.isSafeInteger(value) || Math.abs(value) > MAX_BALANCE_CENTS)) {
      throw new PublicError("Balances must be whole cents within range", 422);
    }
  }
  const db = getDb();
  const statement = db.select({ id: statements.id }).from(statements).where(eq(statements.id, statementId)).get();
  if (!statement) throw new PublicError("Statement not found", 404);
  const cleared = input.openingCents === null && input.closingCents === null;
  db.update(statements)
    .set({
      openingBalanceCents: input.openingCents,
      closingBalanceCents: input.closingCents,
      balanceSource: cleared ? null : "manual",
    })
    .where(eq(statements.id, statementId))
    .run();
  return { ...input, source: cleared ? null : "manual" };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

type StatementRow = {
  id: string;
  accountId: string;
  raw: string;
  spec: string | null;
  importedAt: string | null;
  openingCents: number | null;
  closingCents: number | null;
};

/**
 * The statement's rows as they stand in the ledger. The file is parsed again
 * with the parser that imported it, and each distinct row is looked up by
 * fingerprint in the account, so rows that another statement brought in
 * (overlapping exports) still count, and rows dedup dropped or the owner
 * deleted do not. Without a usable parser, the rows the statement inserted are
 * used instead.
 */
function statementMovement(statement: StatementRow): {
  movementCents: number;
  start: string | null;
  end: string | null;
} {
  const db = getDb();
  const spec = statement.spec ? parserSpecSchema.safeParse(parseJson(statement.spec)) : null;
  if (spec?.success) {
    const parsed = applyParserSpec(statement.raw, spec.data);
    const dates = parsed.transactions.map((row) => row.postedAt).sort();
    const fingerprints = [
      ...new Set(
        parsed.transactions.map((row) =>
          fingerprint(statement.accountId, row.postedAt, row.amountCents, row.description),
        ),
      ),
    ];
    let movementCents = 0;
    for (const part of chunks(fingerprints)) {
      for (const row of db
        .select({ amountCents: transactions.amountCents })
        .from(transactions)
        .where(and(eq(transactions.accountId, statement.accountId), inArray(transactions.fingerprint, part)))
        .all()) {
        movementCents += row.amountCents;
      }
    }
    return { movementCents, start: dates[0] ?? null, end: dates[dates.length - 1] ?? null };
  }
  const rows = db
    .select({ amountCents: transactions.amountCents, postedAt: transactions.postedAt })
    .from(transactions)
    .where(eq(transactions.statementId, statement.id))
    .all();
  const dates = rows.map((row) => row.postedAt).sort();
  return {
    movementCents: rows.reduce((sum, row) => sum + row.amountCents, 0),
    start: dates[0] ?? null,
    end: dates[dates.length - 1] ?? null,
  };
}

/** Reconciliation of every account's imported statements, keyed by account id. */
export function loadReconciliations(): Map<string, AccountReconciliation> {
  const rows: StatementRow[] = getDb()
    .select({
      id: statements.id,
      accountId: statements.accountId,
      raw: statements.raw,
      spec: parsers.spec,
      importedAt: statements.importedAt,
      openingCents: statements.openingBalanceCents,
      closingCents: statements.closingBalanceCents,
    })
    .from(statements)
    .leftJoin(parsers, eq(statements.parserId, parsers.id))
    .where(eq(statements.status, "imported"))
    .all();

  const byAccount = new Map<string, Parameters<typeof reconcileAccount>[0][number][]>();
  for (const row of rows) {
    const { movementCents, start, end } = statementMovement(row);
    const list = byAccount.get(row.accountId) ?? [];
    list.push({
      id: row.id,
      periodStart: start,
      periodEnd: end,
      openingCents: row.openingCents,
      closingCents: row.closingCents,
      movementCents,
      importedAt: row.importedAt,
    });
    byAccount.set(row.accountId, list);
  }
  return new Map([...byAccount].map(([accountId, list]) => [accountId, reconcileAccount(list)]));
}
