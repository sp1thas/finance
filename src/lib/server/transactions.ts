import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, decisions, deletedFingerprints, transactions } from "@/db/schema";
import { groupDuplicates, type DuplicateGroup } from "@/lib/dedup";
import { ulid } from "@/lib/ids";
import { vendorToken } from "@/lib/parser/normalize";
import { localRuleProposal, type RuleProposal } from "@/lib/rules/propose";
import { categoryByPath } from "./categories";

export type TransactionRow = typeof transactions.$inferSelect;

export type ReviewItem = TransactionRow & {
  accountLabel: string;
  accountOrg: string;
  accountPerson: string;
  accountType: string;
};

export type ReviewCursor = { postedAt: string; createdAt: string; id: string };

export function encodeReviewCursor(cursor: ReviewCursor): string {
  return `${cursor.postedAt}~${cursor.createdAt}~${cursor.id}`;
}

export function decodeReviewCursor(value: string | undefined): ReviewCursor | null {
  if (!value) return null;
  const [postedAt, createdAt, id] = value.split("~");
  if (!postedAt || !createdAt || !id) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(postedAt)) return null;
  return { postedAt, createdAt, id };
}

export type ReviewPage = {
  items: ReviewItem[];
  next: ReviewCursor | null;
  previous: ReviewCursor | null;
};

/**
 * Cursor pagination, not offsets: approving rows shrinks the queue, and an
 * offset would silently skip transactions whose position shifted.
 */
export function loadReviewPage(
  limit: number,
  accountId: string | undefined,
  direction: { after?: ReviewCursor | null; before?: ReviewCursor | null },
): ReviewPage {
  const db = getDb();
  const openStatuses = or(
    eq(transactions.status, "uncategorized"),
    eq(transactions.status, "suggested"),
  );
  const base = [openStatuses];
  if (accountId) base.push(eq(transactions.accountId, accountId));

  const backwards = Boolean(direction.before);
  const cursor = direction.after ?? direction.before ?? null;
  if (cursor) {
    const comparison =
      direction.before
        ? sql`(${transactions.postedAt}, ${transactions.createdAt}, ${transactions.id}) > (${cursor.postedAt}, ${cursor.createdAt}, ${cursor.id})`
        : sql`(${transactions.postedAt}, ${transactions.createdAt}, ${transactions.id}) < (${cursor.postedAt}, ${cursor.createdAt}, ${cursor.id})`;
    base.push(comparison);
  }

  const order = backwards
    ? [asc(transactions.postedAt), asc(transactions.createdAt), asc(transactions.id)]
    : [desc(transactions.postedAt), desc(transactions.createdAt), desc(transactions.id)];

  const rows = db
    .select({
      transaction: transactions,
      org: accounts.org,
      person: accounts.person,
      type: accounts.type,
    })
    .from(transactions)
    .innerJoin(accounts, eq(transactions.accountId, accounts.id))
    .where(and(...base))
    .orderBy(...order)
    .limit(limit + 1)
    .all();

  const more = rows.length > limit;
  const pageRows = rows.slice(0, limit);
  if (backwards) pageRows.reverse();

  const items = pageRows.map((row) => ({
    ...row.transaction,
    accountLabel: `${row.org} · ${row.person} · ${row.type}`,
    accountOrg: row.org,
    accountPerson: row.person,
    accountType: row.type,
  }));

  const first = items[0];
  const last = items[items.length - 1];
  const cursorOf = (item: ReviewItem): ReviewCursor => ({
    postedAt: item.postedAt,
    createdAt: item.createdAt,
    id: item.id,
  });

  return {
    items,
    next: items.length > 0 && (backwards || more) ? cursorOf(last) : null,
    previous: items.length > 0 && (backwards ? more : Boolean(direction.after)) ? cursorOf(first) : null,
  };
}

export type CategorizeResult =
  | { ok: true; transaction: TransactionRow; proposal: RuleProposal | null }
  | { ok: false; error: string };

export function categorizeTransaction(input: {
  transactionId: string;
  categoryPath: string;
  status?: "approved" | "suggested";
  source?: "manual" | "ai" | "rule" | "memory";
  confidence?: number;
  reason?: string | null;
  ruleId?: string | null;
  model?: string | null;
}): CategorizeResult {
  const db = getDb();
  const transaction = db.select().from(transactions).where(eq(transactions.id, input.transactionId)).get();
  if (!transaction) return { ok: false, error: "Transaction not found" };

  const category = categoryByPath(input.categoryPath);
  if (!category) return { ok: false, error: `Unknown category: ${input.categoryPath}` };

  const now = new Date().toISOString();
  const status = input.status ?? "approved";
  const source = input.source ?? "manual";

  const vendor = transaction.vendor || vendorToken(transaction.description) || null;

  db.update(transactions)
    .set({
      categoryId: category.id,
      categoryPath: category.path,
      status,
      source,
      confidence: input.confidence ?? (source === "manual" ? 1 : transaction.confidence),
      reason: input.reason ?? (source === "manual" ? "Categorised by you" : transaction.reason),
      ruleId: input.ruleId ?? null,
      vendor,
      updatedAt: now,
    })
    .where(eq(transactions.id, transaction.id))
    .run();

  db.insert(decisions)
    .values({
      id: ulid(),
      transactionId: transaction.id,
      action: status === "approved" ? "approved" : "suggested",
      categoryPath: category.path,
      source,
      ruleId: input.ruleId ?? null,
      model: input.model ?? null,
      payload: null,
      createdAt: now,
    })
    .run();

  const updated = db.select().from(transactions).where(eq(transactions.id, transaction.id)).get()!;

  const proposal =
    source !== "rule" && status === "approved"
      ? localRuleProposal({
          description: updated.description,
          counterparty: updated.counterparty,
          vendor: updated.vendor,
          categoryPath: category.path,
          categoryLabel: category.path.split(":").slice(1).join(" › "),
        })
      : null;

  return { ok: true, transaction: updated, proposal };
}

export function setTransactionsStatus(
  ids: string[],
  status: "approved" | "uncategorized" | "excluded",
): number {
  if (ids.length === 0) return 0;
  const db = getDb();
  const now = new Date().toISOString();
  db.update(transactions)
    .set({ status, updatedAt: now })
    .where(inArray(transactions.id, ids))
    .run();
  return ids.length;
}

/**
 * Deleting is permanent: the fingerprint is tombstoned so a later import of an
 * overlapping statement cannot bring the row back. If the row was categorised
 * and an uncategorised duplicate survives, the category moves to the survivor
 * so the work is not lost either.
 */
export function deleteTransaction(id: string): boolean {
  const db = getDb();
  const existing = db.select().from(transactions).where(eq(transactions.id, id)).get();
  if (!existing) return false;

  const now = new Date().toISOString();

  db.transaction((tx) => {
    if (existing.categoryPath) {
      const survivor = tx
        .select()
        .from(transactions)
        .where(
          and(
            eq(transactions.accountId, existing.accountId),
            eq(transactions.similarityKey, existing.similarityKey),
            isNull(transactions.categoryPath),
            ne(transactions.id, id),
          ),
        )
        .get();

      if (survivor) {
        tx.update(transactions)
          .set({
            categoryId: existing.categoryId,
            categoryPath: existing.categoryPath,
            status: existing.status,
            confidence: existing.confidence,
            reason: "Category carried over from a deleted duplicate",
            source: existing.source,
            ruleId: existing.ruleId,
            updatedAt: now,
          })
          .where(eq(transactions.id, survivor.id))
          .run();

        tx.insert(decisions)
          .values({
            id: ulid(),
            transactionId: survivor.id,
            action: "approved",
            categoryPath: existing.categoryPath,
            source: existing.source,
            ruleId: existing.ruleId,
            model: null,
            payload: JSON.stringify({ carriedFrom: id }),
            createdAt: now,
          })
          .run();
      }
    }

    tx.insert(deletedFingerprints)
      .values({
        id: ulid(),
        accountId: existing.accountId,
        fingerprint: existing.fingerprint,
        description: existing.description,
        postedAt: existing.postedAt,
        amountCents: existing.amountCents,
        deletedAt: now,
      })
      .onConflictDoNothing()
      .run();

    tx.delete(decisions).where(eq(decisions.transactionId, id)).run();
    tx.delete(transactions).where(eq(transactions.id, id)).run();
  });

  return true;
}

export function updateTransaction(input: {
  id: string;
  categoryPath?: string | null;
  status?: string;
  notes?: string | null;
}): TransactionRow | null {
  const db = getDb();
  const transaction = db.select().from(transactions).where(eq(transactions.id, input.id)).get();
  if (!transaction) return null;

  const patch: Partial<typeof transactions.$inferInsert> = { updatedAt: new Date().toISOString() };
  if (input.status) patch.status = input.status;
  if (input.notes !== undefined) patch.notes = input.notes;
  if (input.categoryPath === null) {
    patch.categoryId = null;
    patch.categoryPath = null;
    patch.status = input.status ?? "uncategorized";
    patch.confidence = null;
    patch.reason = null;
    patch.source = null;
    patch.ruleId = null;
  } else if (typeof input.categoryPath === "string") {
    const category = categoryByPath(input.categoryPath);
    if (!category) return null;
    patch.categoryId = category.id;
    patch.categoryPath = category.path;
    patch.status = input.status ?? "approved";
    patch.source = "manual";
    patch.confidence = 1;
    patch.reason = "Categorised by you";
  }

  db.update(transactions).set(patch).where(eq(transactions.id, input.id)).run();
  return db.select().from(transactions).where(eq(transactions.id, input.id)).get() ?? null;
}

export type UncategorizedFilter = {
  accountId?: string;
  person?: string;
  status?: string;
  source?: string;
  category?: string;
  vendor?: string;
  q?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
};

function transactionWhere(filter: Omit<UncategorizedFilter, "limit" | "offset">) {
  const clauses = [];
  if (filter.accountId) clauses.push(eq(transactions.accountId, filter.accountId));
  if (filter.person) clauses.push(eq(accounts.person, filter.person));
  if (filter.status && filter.status !== "all") clauses.push(eq(transactions.status, filter.status));
  if (filter.source && filter.source !== "all") clauses.push(eq(transactions.source, filter.source));
  if (filter.category) {
    clauses.push(sql`${transactions.categoryPath} like ${`${filter.category}%`}`);
  }
  if (filter.vendor) {
    clauses.push(sql`lower(coalesce(${transactions.vendor}, '')) = ${filter.vendor.toLowerCase()}`);
  }
  if (filter.from) clauses.push(gte(transactions.postedAt, filter.from));
  if (filter.to) clauses.push(lte(transactions.postedAt, filter.to));
  if (filter.q) {
    const like = `%${filter.q.toLowerCase()}%`;
    clauses.push(
      or(
        sql`lower(${transactions.description}) like ${like}`,
        sql`lower(coalesce(${transactions.counterparty}, '')) like ${like}`,
        sql`lower(coalesce(${transactions.categoryPath}, '')) like ${like}`,
      ),
    );
  }
  return clauses.length > 0 ? and(...clauses) : undefined;
}

export type DuplicateRow = {
  id: string;
  accountId: string;
  accountLabel: string;
  postedAt: string;
  amountCents: number;
  currency: string;
  description: string;
  vendor: string | null;
  categoryPath: string | null;
  status: string;
  createdAt: string;
  statementId: string | null;
  sourceRow: number | null;
};

/**
 * Duplicate candidates across the whole filtered ledger, not just the visible
 * page: two rows of the same amount can land on different pages.
 */
export function findDuplicateGroups(
  filter: Omit<UncategorizedFilter, "limit" | "offset">,
  scanLimit = 5000,
): DuplicateGroup<DuplicateRow>[] {
  const rows = getDb()
    .select({
      id: transactions.id,
      accountId: transactions.accountId,
      postedAt: transactions.postedAt,
      amountCents: transactions.amountCents,
      currency: transactions.currency,
      description: transactions.description,
      vendor: transactions.vendor,
      categoryPath: transactions.categoryPath,
      status: transactions.status,
      createdAt: transactions.createdAt,
      statementId: transactions.statementId,
      sourceRow: transactions.sourceRow,
      org: accounts.org,
      person: accounts.person,
      type: accounts.type,
    })
    .from(transactions)
    .innerJoin(accounts, eq(transactions.accountId, accounts.id))
    .where(transactionWhere(filter))
    .orderBy(desc(transactions.postedAt), desc(transactions.createdAt))
    .limit(scanLimit)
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
      categoryPath: row.categoryPath,
      status: row.status,
      createdAt: row.createdAt,
      statementId: row.statementId,
      sourceRow: row.sourceRow,
    }));

  return groupDuplicates(rows);
}

export function searchTransactions(filter: UncategorizedFilter) {
  const db = getDb();
  const where = transactionWhere(filter);
  const limit = Math.min(filter.limit ?? 100, 500);
  const offset = filter.offset ?? 0;

  const rows = db
    .select({
      transaction: transactions,
      org: accounts.org,
      person: accounts.person,
      type: accounts.type,
    })
    .from(transactions)
    .innerJoin(accounts, eq(transactions.accountId, accounts.id))
    .where(where)
    .orderBy(desc(transactions.postedAt), desc(transactions.createdAt))
    .limit(limit)
    .offset(offset)
    .all();

  return rows.map((row) => ({
    ...row.transaction,
    accountLabel: `${row.org} · ${row.person} · ${row.type}`,
  }));
}
