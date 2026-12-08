import { inArray, or } from "drizzle-orm";
import { getDb } from "@/db";
import { decisions, rules, transactions, transfers } from "@/db/schema";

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
