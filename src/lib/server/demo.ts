import { and, count, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, deletedFingerprints, statements, transactions } from "@/db/schema";
import { fileHash } from "@/lib/dedup";
import { PublicError } from "@/lib/errors";
import { demoCategoryFor } from "@/lib/fixtures/demo";
import { BANK_FIXTURES, DEMO_ACCOUNTS, readBankFixture, type BankFixtureAccount } from "@/lib/fixtures/statements";
import { describeSpec } from "@/lib/parser/describe";
import { categoryByPath } from "./categories";
import { convertUpload, importStatement, storeStatement } from "./imports";
import { chunks, purgeTransactions } from "./statements";

export const DEMO_SOURCE = "demo";
const DEMO_REASON = "Demo data: pre-categorised so the demo works without an API key";

export type DemoLoadSummary = { accounts: number; statements: number; transactions: number; categorised: number };
export type DemoRemoveSummary = { accounts: number; statements: number; transactions: number; keptAccounts: number };

export function isDemoLoaded(): boolean {
  const row = getDb().select({ value: count() }).from(accounts).where(eq(accounts.isDemo, true)).get();
  return Number(row?.value ?? 0) > 0;
}

function demoAccountId(account: BankFixtureAccount): string {
  const key = Object.entries(DEMO_ACCOUNTS).find(([, candidate]) => candidate === account)?.[0];
  /* v8 ignore next */
  if (!key) throw new Error("Demo fixture uses an account outside DEMO_ACCOUNTS");
  return `demo-${key}`;
}

/**
 * Loads the synthetic statements through the same upload and import code a
 * real file goes through (guessed spec, approved parser, dedup, suspects),
 * then writes the demo categories onto rows no approved rule claimed. Needs
 * no API key and makes no network call. Refuses to run twice, and refuses
 * rather than mixing demo rows into accounts or files the owner already has.
 */
export async function loadDemoData(): Promise<DemoLoadSummary> {
  if (isDemoLoaded()) throw new PublicError("The demo data is already loaded", 409);
  const db = getDb();

  // Convert everything first, so a conflict is found before anything is written.
  const prepared = [];
  for (const fixture of BANK_FIXTURES) {
    const converted = await convertUpload(readBankFixture(fixture.id), fixture.filename);
    const taken = db.select({ id: statements.id }).from(statements).where(eq(statements.fileHash, fileHash(converted.csv))).get();
    if (taken) throw new PublicError(`The demo file ${fixture.filename} is already in your ledger`, 409);
    prepared.push({ fixture, converted, accountId: demoAccountId(fixture.account) });
  }
  for (const account of Object.values(DEMO_ACCOUNTS)) {
    const clash = db
      .select({ id: accounts.id })
      .from(accounts)
      .where(
        and(
          eq(accounts.org, account.org),
          eq(accounts.person, account.person),
          eq(accounts.type, account.type),
          eq(accounts.currency, account.currency),
        ),
      )
      .get();
    if (clash) throw new PublicError(`You already have an account named like the demo one (${account.org})`, 409);
  }

  const now = new Date().toISOString();
  const summary: DemoLoadSummary = { accounts: 0, statements: 0, transactions: 0, categorised: 0 };
  try {
    for (const [key, account] of Object.entries(DEMO_ACCOUNTS)) {
      db.insert(accounts).values({ id: `demo-${key}`, ...account, isDemo: true, createdAt: now }).run();
      summary.accounts += 1;
    }

    for (const { fixture, converted, accountId } of prepared) {
      const stored = storeStatement({ accountId, filename: fixture.filename, converted, isDemo: true });
      const spec = stored.approvedParser?.spec ?? stored.guess.spec;
      const prompt = stored.approvedParser?.prompt ?? describeSpec(spec);
      const outcome = importStatement({ statementId: stored.statementId, prompt, spec });
      summary.statements += 1;
      summary.transactions += outcome.report.added;
      summary.categorised += categoriseDemoRows(stored.statementId);
    }
  } catch (error) {
    removeDemoData();
    throw error;
  }
  return summary;
}

function categoriseDemoRows(statementId: string): number {
  const db = getDb();
  const rows = db
    .select({ id: transactions.id, description: transactions.description })
    .from(transactions)
    .where(and(eq(transactions.statementId, statementId), eq(transactions.status, "uncategorized")))
    .all();
  const now = new Date().toISOString();
  let categorised = 0;
  db.transaction((tx) => {
    for (const row of rows) {
      const path = demoCategoryFor(row.description);
      const category = path ? categoryByPath(path) : null;
      if (!category) continue;
      tx.update(transactions)
        .set({
          categoryId: category.id,
          categoryPath: category.path,
          status: "suggested",
          source: DEMO_SOURCE,
          confidence: 0.9,
          reason: DEMO_REASON,
          updatedAt: now,
        })
        .where(eq(transactions.id, row.id))
        .run();
      categorised += 1;
    }
  });
  return categorised;
}

/**
 * Deletes demo statements and their transactions (with transfer pairs and
 * decisions), then the demo accounts. Nothing the owner imported is touched:
 * a demo account that also holds a statement the owner uploaded is kept, with
 * that statement, and stops being marked as demo.
 */
export function removeDemoData(): DemoRemoveSummary {
  const db = getDb();
  const demoAccounts = db.select({ id: accounts.id }).from(accounts).where(eq(accounts.isDemo, true)).all();
  const demoAccountIds = demoAccounts.map((row) => row.id);
  const demoStatementIds = db
    .select({ id: statements.id })
    .from(statements)
    .where(eq(statements.isDemo, true))
    .all()
    .map((row) => row.id);

  const summary: DemoRemoveSummary = { accounts: 0, statements: demoStatementIds.length, transactions: 0, keptAccounts: 0 };
  if (demoAccountIds.length === 0 && demoStatementIds.length === 0) return summary;

  const doomed = new Set<string>();
  for (const part of chunks(demoStatementIds)) {
    db.select({ id: transactions.id })
      .from(transactions)
      .where(inArray(transactions.statementId, part))
      .all()
      .forEach((row) => doomed.add(row.id));
  }
  // Rows in a demo account whose statement is gone can only have come from the demo.
  for (const part of chunks(demoAccountIds)) {
    db.select({ id: transactions.id })
      .from(transactions)
      .where(and(inArray(transactions.accountId, part), isNull(transactions.statementId)))
      .all()
      .forEach((row) => doomed.add(row.id));
  }
  summary.transactions = doomed.size;

  db.transaction((tx) => {
    purgeTransactions(tx, [...doomed]);
    for (const part of chunks(demoStatementIds)) tx.delete(statements).where(inArray(statements.id, part)).run();

    for (const accountId of demoAccountIds) {
      const ownStatements = tx
        .select({ value: count() })
        .from(statements)
        .where(eq(statements.accountId, accountId))
        .get();
      const ownRows = tx.select({ value: count() }).from(transactions).where(eq(transactions.accountId, accountId)).get();
      if (Number(ownStatements?.value ?? 0) > 0 || Number(ownRows?.value ?? 0) > 0) {
        tx.update(accounts).set({ isDemo: false }).where(eq(accounts.id, accountId)).run();
        summary.keptAccounts += 1;
        continue;
      }
      tx.delete(deletedFingerprints).where(eq(deletedFingerprints.accountId, accountId)).run();
      // Parsers cascade with the account.
      tx.delete(accounts).where(eq(accounts.id, accountId)).run();
      summary.accounts += 1;
    }
  });
  return summary;
}

