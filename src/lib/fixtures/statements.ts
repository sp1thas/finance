import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Synthetic bank statements in `fixtures/statements/`, written by
 * `scripts/generate-fixtures.mjs`. Every name and amount is invented. Tests
 * import them; the demo data feature seeds from the same list, in this order
 * (the February checking export overlaps January on purpose).
 */
export type BankFixtureAccount = {
  org: string;
  person: string;
  type: string;
  currency: string;
};

export type BankFixture = {
  id: string;
  filename: string;
  summary: string;
  account: BankFixtureAccount;
};

const DEMO_PERSON = "Demo Person";

export const DEMO_ACCOUNTS = {
  checking: { org: "Example Bank", person: DEMO_PERSON, type: "checking", currency: "EUR" },
  savings: { org: "Example Bank", person: DEMO_PERSON, type: "savings", currency: "EUR" },
  greek: { org: "Τράπεζα Παράδειγμα", person: DEMO_PERSON, type: "checking", currency: "EUR" },
  card: { org: "Sample Card Co", person: DEMO_PERSON, type: "card", currency: "EUR" },
} satisfies Record<string, BankFixtureAccount>;

export const BANK_FIXTURES: readonly BankFixture[] = [
  {
    id: "checking-2026-01",
    filename: "example-checking-2026-01.csv",
    summary: "UTF-8, comma, ISO dates, signed amount; salary, card spend, two outgoing transfers, one exact duplicate",
    account: DEMO_ACCOUNTS.checking,
  },
  {
    id: "checking-2026-02",
    filename: "example-checking-2026-02.csv",
    summary: "Later export of the same account overlapping January: repeats and one same-day same-amount suspect",
    account: DEMO_ACCOUNTS.checking,
  },
  {
    id: "savings-2026-01",
    filename: "example-savings-2026-01.csv",
    summary: "Semicolon, DD/MM/YYYY, debit and credit columns, comma decimals; the incoming leg of a transfer",
    account: DEMO_ACCOUNTS.savings,
  },
  {
    id: "greek-windows-1253",
    filename: "example-greek-windows-1253.csv",
    summary: "Greek headers in windows-1253, semicolon, DD/MM/YYYY, 1.234,56 amounts, one exact duplicate",
    account: DEMO_ACCOUNTS.greek,
  },
  {
    id: "card-2026-01",
    filename: "example-card-2026-01.xlsx",
    summary: "XLSX with date cells, debit and credit columns, a refund, a duplicate and a wallet top-up",
    account: DEMO_ACCOUNTS.card,
  },
];

/** Resolved from the working directory, which is the repo root for `next` and `vitest`. */
export function fixturesDir(): string {
  return join(process.cwd(), "fixtures", "statements");
}

export function getBankFixture(id: string): BankFixture {
  const fixture = BANK_FIXTURES.find((candidate) => candidate.id === id);
  if (!fixture) throw new Error(`Unknown bank fixture: ${id}`);
  return fixture;
}

/** The raw bytes as a bank would hand them over, ready for `fileToCsv`. */
export function readBankFixture(id: string): Buffer {
  return readFileSync(join(fixturesDir(), getBankFixture(id).filename));
}
