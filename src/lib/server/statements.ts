import { and, asc, eq, inArray, ne, or } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, decisions, parsers, rules, statements, transactions, transfers } from "@/db/schema";
import { PublicError } from "@/lib/errors";
import { importParsedRows } from "@/lib/import";
import { applyParserSpec } from "@/lib/parser/apply";
import { parserSpecSchema } from "@/lib/parser/spec";

export type StatementDeletion = {
  statementId: string;
  filename: string;
  /** Ledger rows removed with the statement. */
  deleted: number;
  /** Rows of other statements of the account brought back because they had been skipped as duplicates of deleted rows. */
  restored: number;
  /** Legs of confirmed transfers whose other leg was deleted; back to uncategorised and open to pairing again. */
  releasedTransferLegs: number;
};

/**
 * Undoes an import: deletes the statement with its transactions and what was
 * derived from them (see `purgeTransactions`). Then dedup is re-evaluated for
 * the rest of the account: every other imported statement is re-applied with
 * the parser it was imported with, oldest first, so a row that had been
 * skipped as an exact duplicate of a deleted row is inserted again under its
 * own statement. Tombstoned rows stay deleted. Duplicate suspects, transfer
 * suggestions and analytics are derived from the ledger, so they follow.
 */
export function deleteStatement(id: string): StatementDeletion {
  const db = getDb();
  const statement = db.select().from(statements).where(eq(statements.id, id)).get();
  if (!statement) throw new PublicError("Statement not found", 404);

  const ids = db
    .select({ id: transactions.id })
    .from(transactions)
    .where(eq(transactions.statementId, id))
    .all()
    .map((row) => row.id);

  let released: string[] = [];
  db.transaction((tx) => {
    released = purgeTransactions(tx, ids);
    tx.delete(statements).where(eq(statements.id, id)).run();
  });

  const restored = ids.length > 0 ? reimportAccount(statement.accountId) : 0;
  return {
    statementId: id,
    filename: statement.filename,
    deleted: ids.length,
    restored,
    releasedTransferLegs: released.length,
  };
}

/** Re-applies every imported statement of the account; only rows missing from the ledger are added. */
function reimportAccount(accountId: string): number {
  const db = getDb();
  const account = db.select().from(accounts).where(eq(accounts.id, accountId)).get();
  /* v8 ignore next */
  if (!account) return 0;
  const others = db
    .select({ id: statements.id, raw: statements.raw, spec: parsers.spec })
    .from(statements)
    .innerJoin(parsers, eq(statements.parserId, parsers.id))
    .where(and(eq(statements.accountId, accountId), eq(statements.status, "imported")))
    .orderBy(asc(statements.importedAt), asc(statements.createdAt))
    .all();

  let restored = 0;
  for (const other of others) {
    const spec = parserSpecSchema.safeParse(JSON.parse(other.spec));
    if (!spec.success) continue;
    const parsed = applyParserSpec(other.raw, spec.data);
    const report = importParsedRows({
      statementId: other.id,
      accountId,
      currency: account.currency,
      rows: parsed.transactions,
      anomalies: parsed.anomalies,
    });
    restored += report.added;
  }
  return restored;
}

/**
 * Drops a statement that was uploaded but never imported, so the wizard can
 * replace it after the owner picks another sheet or encoding. An imported
 * statement is never touched here.
 */
export function discardUploadedStatement(id: string, accountId: string): boolean {
  const result = getDb()
    .delete(statements)
    .where(and(eq(statements.id, id), eq(statements.accountId, accountId), ne(statements.status, "imported")))
    .run();
  return result.changes > 0;
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/** SQLite caps bound parameters per statement; stay well below it. */
const CHUNK = 500;

export function chunks<T>(values: readonly T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < values.length; index += size) out.push(values.slice(index, index + size));
  return out;
}

/**
 * Removes transactions and everything derived from them: their decisions,
 * every transfer pair (confirmed or dismissed) they are a leg of, and a rule's
 * pointer back to the row it was created from. A surviving leg of a confirmed
 * transfer goes back to uncategorised, exactly as unlinking would leave it, so
 * it can be paired again. Not tombstoned: the rows may be imported again.
 * Returns the ids of the surviving legs that were released.
 */
export function purgeTransactions(tx: Tx, ids: readonly string[]): string[] {
  if (ids.length === 0) return [];
  const doomed = new Set(ids);
  const released = new Set<string>();
  const now = new Date().toISOString();

  for (const part of chunks(ids)) {
    const pairs = tx
      .select()
      .from(transfers)
      .where(or(inArray(transfers.debitTransactionId, part), inArray(transfers.creditTransactionId, part)))
      .all();
    for (const pair of pairs) {
      if (pair.status === "confirmed") {
        for (const leg of [pair.debitTransactionId, pair.creditTransactionId]) {
          if (!doomed.has(leg)) released.add(leg);
        }
      }
    }
    const pairIds = pairs.map((pair) => pair.id);
    for (const pairPart of chunks(pairIds)) {
      tx.delete(transfers).where(inArray(transfers.id, pairPart)).run();
    }
  }

  const survivors = [...released];
  for (const part of chunks(survivors)) {
    tx.update(transactions)
      .set({
        transferId: null,
        categoryId: null,
        categoryPath: null,
        status: "uncategorized",
        confidence: null,
        reason: null,
        source: null,
        ruleId: null,
        updatedAt: now,
      })
      .where(inArray(transactions.id, part))
      .run();
  }

  for (const part of chunks(ids)) {
    tx.update(rules).set({ sourceTransactionId: null }).where(inArray(rules.sourceTransactionId, part)).run();
    tx.delete(decisions).where(inArray(decisions.transactionId, part)).run();
    tx.delete(transactions).where(inArray(transactions.id, part)).run();
  }

  return survivors;
}
