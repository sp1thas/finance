import { count, desc } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, statements, transactions } from "@/db/schema";
import type { AccountReconciliation, StatementReconciliation } from "@/lib/reconcile";
import { loadReconciliations } from "@/lib/server/balances";

export type StatementSummary = {
  id: string;
  filename: string;
  status: string;
  rowCount: number;
  transactionCount: number;
  isDemo: boolean;
  createdAt: string;
  importedAt: string | null;
  openingBalanceCents: number | null;
  closingBalanceCents: number | null;
  balanceSource: string | null;
  /** Null for a statement that was uploaded but not imported, or has no rows. */
  reconciliation: StatementReconciliation | null;
};

export type AccountOverview = {
  id: string;
  org: string;
  person: string;
  type: string;
  currency: string;
  isDemo: boolean;
  transactionCount: number;
  statements: StatementSummary[];
  reconciliation: AccountReconciliation | null;
};

/** Every account with its statements, newest first, and how many ledger rows each holds. */
export function loadAccountsOverview(): AccountOverview[] {
  const db = getDb();
  const accountRows = db.select().from(accounts).orderBy(accounts.org, accounts.person, accounts.type).all();
  const statementRows = db
    .select({
      id: statements.id,
      accountId: statements.accountId,
      filename: statements.filename,
      status: statements.status,
      rowCount: statements.rowCount,
      isDemo: statements.isDemo,
      createdAt: statements.createdAt,
      importedAt: statements.importedAt,
      openingBalanceCents: statements.openingBalanceCents,
      closingBalanceCents: statements.closingBalanceCents,
      balanceSource: statements.balanceSource,
    })
    .from(statements)
    .orderBy(desc(statements.createdAt))
    .all();
  const byStatement = new Map(
    db
      .select({ statementId: transactions.statementId, value: count() })
      .from(transactions)
      .groupBy(transactions.statementId)
      .all()
      .map((row) => [row.statementId, Number(row.value)]),
  );
  const byAccount = new Map(
    db
      .select({ accountId: transactions.accountId, value: count() })
      .from(transactions)
      .groupBy(transactions.accountId)
      .all()
      .map((row) => [row.accountId, Number(row.value)]),
  );

  const reconciliations = loadReconciliations();

  return accountRows.map((account) => {
    const reconciliation = reconciliations.get(account.id) ?? null;
    const byId = new Map(reconciliation?.statements.map((statement) => [statement.id, statement]));
    return {
      id: account.id,
      org: account.org,
      person: account.person,
      type: account.type,
      currency: account.currency,
      isDemo: account.isDemo,
      transactionCount: byAccount.get(account.id) ?? 0,
      statements: statementRows
        .filter((row) => row.accountId === account.id)
        .map((row) => ({
          id: row.id,
          filename: row.filename,
          status: row.status,
          rowCount: row.rowCount,
          transactionCount: byStatement.get(row.id) ?? 0,
          isDemo: row.isDemo,
          createdAt: row.createdAt,
          importedAt: row.importedAt,
          openingBalanceCents: row.openingBalanceCents,
          closingBalanceCents: row.closingBalanceCents,
          balanceSource: row.balanceSource,
          reconciliation: byId.get(row.id) ?? null,
        })),
      reconciliation,
    };
  });
}
