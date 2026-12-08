import { and, count, eq, gte, lte, or, sql } from "drizzle-orm";
import Papa from "papaparse";
import { getDb } from "@/db";
import { neutraliseRecord } from "@/lib/csv-safe";
import { accounts, categories, rules, statements, transactions } from "@/db/schema";

export type ExportFilters = {
  status?: string;
  accountId?: string;
  from?: string;
  to?: string;
  q?: string;
};

export const EXPORT_COLUMNS = [
  "id",
  "account_id",
  "org",
  "person",
  "account_type",
  "date",
  "value_date",
  "amount",
  "currency",
  "direction",
  "description_raw",
  "counterparty",
  "vendor",
  "category_path",
  "coicop_division",
  "coicop_group",
  "coicop_class",
  "coicop_leaf",
  "confidence",
  "status",
  "source",
  "rule_id",
  "rule_prompt",
  "statement_file",
  "statement_row",
  "fingerprint",
  "transfer_id",
] as const;

function splitPath(path: string | null): string[] {
  if (!path) return ["", "", "", ""];
  const parts = path.split(":");
  return [parts[1] ?? "", parts[2] ?? "", parts[3] ?? "", parts[4] ?? ""];
}

export function buildExport(filters: ExportFilters, limit = 100_000) {
  const db = getDb();
  const clauses = [];
  if (filters.accountId) clauses.push(eq(transactions.accountId, filters.accountId));
  if (filters.status && filters.status !== "all") clauses.push(eq(transactions.status, filters.status));
  if (filters.from) clauses.push(gte(transactions.postedAt, filters.from));
  if (filters.to) clauses.push(lte(transactions.postedAt, filters.to));
  if (filters.q) {
    const like = `%${filters.q.toLowerCase()}%`;
    clauses.push(
      or(
        sql`lower(${transactions.description}) like ${like}`,
        sql`lower(coalesce(${transactions.counterparty}, '')) like ${like}`,
        sql`lower(coalesce(${transactions.categoryPath}, '')) like ${like}`,
      ),
    );
  }

  const where = clauses.length > 0 ? and(...clauses) : undefined;

  const total =
    db
      .select({ value: count() })
      .from(transactions)
      .where(where)
      .get()?.value ?? 0;

  const rows = db
    .select({
      transaction: transactions,
      org: accounts.org,
      person: accounts.person,
      type: accounts.type,
      statementFile: statements.filename,
      rulePrompt: rules.promptText,
      categoryName: categories.name,
    })
    .from(transactions)
    .innerJoin(accounts, eq(transactions.accountId, accounts.id))
    .leftJoin(statements, eq(transactions.statementId, statements.id))
    .leftJoin(rules, eq(transactions.ruleId, rules.id))
    .leftJoin(categories, eq(transactions.categoryId, categories.id))
    .where(where)
    .orderBy(transactions.postedAt, transactions.postedAt)
    .limit(limit)
    .all();

  const records = rows.map(({ transaction: row, org, person, type, statementFile, rulePrompt }) => {
    const [division, group, klass, leaf] = splitPath(row.categoryPath);
    return neutraliseRecord({
      id: row.id,
      account_id: row.accountId,
      org,
      person,
      account_type: type,
      date: row.postedAt,
      value_date: row.valueDate ?? "",
      amount: (row.amountCents / 100).toFixed(2),
      currency: row.currency,
      direction: row.amountCents >= 0 ? "in" : "out",
      description_raw: row.description,
      counterparty: row.counterparty ?? "",
      vendor: row.vendor ?? "",
      category_path: row.categoryPath ?? "",
      coicop_division: division,
      coicop_group: group,
      coicop_class: klass,
      coicop_leaf: leaf,
      confidence: row.confidence == null ? "" : row.confidence.toFixed(2),
      status: row.status,
      source: row.source ?? "",
      rule_id: row.ruleId ?? "",
      rule_prompt: rulePrompt ?? "",
      statement_file: statementFile ?? "",
      statement_row: row.sourceRow == null ? "" : String(row.sourceRow),
      fingerprint: row.fingerprint,
      transfer_id: row.transferId ?? "",
    });
  });

  const csv = Papa.unparse(records, { columns: [...EXPORT_COLUMNS], newline: "\n" });
  return { csv, count: Number(total), preview: records.slice(0, 12) };
}
