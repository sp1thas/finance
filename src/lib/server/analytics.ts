import { and, eq, gte, lte, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, transactions } from "@/db/schema";
import type { AnalyticsRow } from "@/lib/analytics/aggregate";

export type AnalyticsQuery = {
  from: string;
  to: string;
  previousFrom: string;
  accountId?: string;
  person?: string;
  category?: string;
  q?: string;
  type?: "all" | "out" | "in";
};

export function loadAnalyticsRows(query: AnalyticsQuery): AnalyticsRow[] {
  const clauses = [
    gte(transactions.postedAt, query.previousFrom),
    lte(transactions.postedAt, query.to),
  ];

  if (query.accountId) clauses.push(eq(transactions.accountId, query.accountId));
  if (query.person) clauses.push(eq(accounts.person, query.person));
  if (query.category) {
    clauses.push(sql`${transactions.categoryPath} like ${`${query.category}%`}`);
  }
  if (query.q) {
    const like = `%${query.q.toLowerCase()}%`;
    const search = or(
      sql`lower(${transactions.description}) like ${like}`,
      sql`lower(coalesce(${transactions.counterparty}, '')) like ${like}`,
      sql`lower(coalesce(${transactions.vendor}, '')) like ${like}`,
    );
    if (search) clauses.push(search);
  }
  if (query.type === "out") clauses.push(sql`${transactions.amountCents} < 0`);
  if (query.type === "in") clauses.push(sql`${transactions.amountCents} > 0`);

  return getDb()
    .select({
      id: transactions.id,
      postedAt: transactions.postedAt,
      amountCents: transactions.amountCents,
      currency: transactions.currency,
      categoryPath: transactions.categoryPath,
      status: transactions.status,
      vendor: transactions.vendor,
      counterparty: transactions.counterparty,
      transferId: transactions.transferId,
      accountId: transactions.accountId,
      org: accounts.org,
      person: accounts.person,
      type: accounts.type,
    })
    .from(transactions)
    .innerJoin(accounts, eq(transactions.accountId, accounts.id))
    .where(and(...clauses))
    .all()
    .map((row) => ({
      id: row.id,
      postedAt: row.postedAt,
      amountCents: row.amountCents,
      currency: row.currency,
      categoryPath: row.categoryPath,
      status: row.status,
      vendor: row.vendor,
      counterparty: row.counterparty,
      transferId: row.transferId,
      accountId: row.accountId,
      accountLabel: `${row.org} · ${row.person} · ${row.type}`,
      org: row.org,
      person: row.person,
    }));
}

export function earliestTransactionDate(): string | null {
  const row = getDb()
    .select({ value: sql<string | null>`min(${transactions.postedAt})` })
    .from(transactions)
    .get();
  return row?.value ?? null;
}
