import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, decisions, transfers, transactions } from "@/db/schema";
import { ulid } from "@/lib/ids";
import { suggestTransfers, type TransferRow, type TransferSuggestion } from "@/lib/transfers/match";
import { categoryByPath } from "./categories";

export const TRANSFER_CATEGORY_PATH = "Equity:Internal-transfer:Account-transfer";

export type TransferLeg = {
  id: string;
  accountId: string;
  accountLabel: string;
  postedAt: string;
  amountCents: number;
  currency: string;
  description: string;
  vendor: string | null;
  status: string;
  categoryPath: string | null;
};

function legColumns() {
  return {
    id: transactions.id,
    accountId: transactions.accountId,
    postedAt: transactions.postedAt,
    amountCents: transactions.amountCents,
    currency: transactions.currency,
    description: transactions.description,
    vendor: transactions.vendor,
    status: transactions.status,
    categoryPath: transactions.categoryPath,
    org: accounts.org,
    person: accounts.person,
    type: accounts.type,
  };
}

function toLeg(row: {
  id: string;
  accountId: string;
  postedAt: string;
  amountCents: number;
  currency: string;
  description: string;
  vendor: string | null;
  status: string;
  categoryPath: string | null;
  org: string;
  person: string;
  type: string;
}): TransferLeg {
  return { ...row, accountLabel: `${row.org} · ${row.person} · ${row.type}` };
}

export function loadUnmatchedTransferRows(): TransferRow[] {
  return getDb()
    .select({
      id: transactions.id,
      accountId: transactions.accountId,
      postedAt: transactions.postedAt,
      amountCents: transactions.amountCents,
      currency: transactions.currency,
      description: transactions.description,
      vendor: transactions.vendor,
      status: transactions.status,
      transferId: transactions.transferId,
      org: accounts.org,
      person: accounts.person,
      type: accounts.type,
    })
    .from(transactions)
    .innerJoin(accounts, eq(transactions.accountId, accounts.id))
    .where(isNull(transactions.transferId))
    .all()
    .map((row) => ({
      id: row.id,
      accountId: row.accountId,
      accountLabel: `${row.org} · ${row.person} · ${row.type}`,
      postedAt: row.postedAt,
      amountCents: row.amountCents,
      currency: row.currency,
      description: row.description,
      vendor: row.vendor,
      status: row.status,
      transferId: row.transferId,
    }));
}

export function loadTransferSuggestions(): TransferSuggestion[] {
  const db = getDb();
  const dismissedRows = db
    .select({
      debit: transfers.debitTransactionId,
      credit: transfers.creditTransactionId,
    })
    .from(transfers)
    .where(eq(transfers.status, "dismissed"))
    .all();
  const dismissed = new Set(dismissedRows.map((row) => `${row.debit}|${row.credit}`));
  return suggestTransfers(loadUnmatchedTransferRows(), { dismissed });
}

export type TransferOutcome = { ok: true; transferId: string } | { ok: false; error: string };

/**
 * Links two legs and parks both under Equity:Internal-transfer, so neither
 * counts as spend or income anywhere else in the app.
 */
export function confirmTransfer(input: {
  debitId: string;
  creditId: string;
  score?: number;
  method?: "manual" | "suggested";
}): TransferOutcome {
  const db = getDb();
  const legs = db
    .select()
    .from(transactions)
    .where(inArray(transactions.id, [input.debitId, input.creditId]))
    .all();
  const debit = legs.find((row) => row.id === input.debitId);
  const credit = legs.find((row) => row.id === input.creditId);

  if (!debit || !credit) return { ok: false, error: "One of the legs no longer exists" };
  if (debit.id === credit.id) return { ok: false, error: "A transaction cannot transfer to itself" };
  if (debit.accountId === credit.accountId) return { ok: false, error: "Both legs are in the same account" };
  if (debit.amountCents >= 0 || credit.amountCents <= 0) {
    return { ok: false, error: "A transfer needs one outflow and one inflow" };
  }
  if (debit.transferId || credit.transferId) return { ok: false, error: "One of the legs is already matched" };

  const category = categoryByPath(TRANSFER_CATEGORY_PATH);
  if (!category) return { ok: false, error: "The internal-transfer category is missing" };

  const now = new Date().toISOString();
  const transferId = ulid();

  db.transaction((tx) => {
    tx.delete(transfers)
      .where(
        and(
          eq(transfers.debitTransactionId, debit.id),
          eq(transfers.creditTransactionId, credit.id),
        ),
      )
      .run();

    tx.insert(transfers)
      .values({
        id: transferId,
        debitTransactionId: debit.id,
        creditTransactionId: credit.id,
        score: input.score ?? 0,
        status: "confirmed",
        method: input.method ?? "manual",
        createdAt: now,
      })
      .run();

    for (const leg of [debit, credit]) {
      tx.update(transactions)
        .set({
          transferId,
          categoryId: category.id,
          categoryPath: category.path,
          status: "approved",
          source: "transfer",
          confidence: 1,
          reason: "Matched as an internal transfer",
          ruleId: null,
          updatedAt: now,
        })
        .where(eq(transactions.id, leg.id))
        .run();

      tx.insert(decisions)
        .values({
          id: ulid(),
          transactionId: leg.id,
          action: "transfer",
          categoryPath: category.path,
          source: "transfer",
          ruleId: null,
          model: null,
          payload: JSON.stringify({ transferId }),
          createdAt: now,
        })
        .run();
    }
  });

  return { ok: true, transferId };
}

export function dismissTransfer(debitId: string, creditId: string): boolean {
  const db = getDb();
  const confirmed = db
    .select({ id: transfers.id })
    .from(transfers)
    .where(
      and(
        eq(transfers.debitTransactionId, debitId),
        eq(transfers.creditTransactionId, creditId),
        eq(transfers.status, "confirmed"),
      ),
    )
    .get();
  if (confirmed) return false;

  db.insert(transfers)
    .values({
      id: ulid(),
      debitTransactionId: debitId,
      creditTransactionId: creditId,
      score: 0,
      status: "dismissed",
      method: "manual",
      createdAt: new Date().toISOString(),
    })
    .onConflictDoNothing()
    .run();
  return true;
}

export function unlinkTransfer(id: string): boolean {
  const db = getDb();
  const transfer = db.select().from(transfers).where(eq(transfers.id, id)).get();
  if (!transfer) return false;

  const now = new Date().toISOString();
  db.transaction((tx) => {
    tx.update(transactions)
      .set({
        transferId: null,
        categoryId: null,
        categoryPath: null,
        status: "uncategorized",
        confidence: null,
        reason: null,
        source: null,
        updatedAt: now,
      })
      .where(inArray(transactions.id, [transfer.debitTransactionId, transfer.creditTransactionId]))
      .run();
    tx.delete(transfers).where(eq(transfers.id, id)).run();
  });
  return true;
}

export type ConfirmedTransfer = {
  id: string;
  score: number;
  method: string;
  createdAt: string;
  debit: TransferLeg;
  credit: TransferLeg;
};

export function loadConfirmedTransfers(limit = 100): ConfirmedTransfer[] {
  const db = getDb();
  const rows = db
    .select()
    .from(transfers)
    .where(eq(transfers.status, "confirmed"))
    .orderBy(desc(transfers.createdAt))
    .limit(limit)
    .all();
  if (rows.length === 0) return [];

  const ids = rows.flatMap((row) => [row.debitTransactionId, row.creditTransactionId]);
  const legs = db
    .select(legColumns())
    .from(transactions)
    .innerJoin(accounts, eq(transactions.accountId, accounts.id))
    .where(inArray(transactions.id, ids))
    .all();
  const byId = new Map(legs.map((leg) => [leg.id, toLeg(leg)]));

  return rows.flatMap((row) => {
    const debit = byId.get(row.debitTransactionId);
    const credit = byId.get(row.creditTransactionId);
    if (!debit || !credit) return [];
    return [
      {
        id: row.id,
        score: row.score,
        method: row.method,
        createdAt: row.createdAt,
        debit,
        credit,
      },
    ];
  });
}
