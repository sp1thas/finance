import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { fileToCsv } from "@/lib/ingest/file-to-csv";
import { applyParserSpec, hasBlockingAnomalies } from "@/lib/parser/apply";
import { guessSpec } from "@/lib/parser/guess";
import { BANK_FIXTURES, getBankFixture, readBankFixture, type BankFixtureAccount } from "@/lib/fixtures/statements";

type ImportModule = typeof import("@/lib/import");
type DbModule = typeof import("@/db");
let importer: ImportModule;
let dbModule: DbModule;
let schema: typeof import("@/db/schema");
let transfers: typeof import("@/lib/server/transfers");

beforeAll(async () => {
  process.env.TXN_HOME = mkdtempSync(join(tmpdir(), "pennyloom-fixtures-"));
  dbModule = await import("@/db");
  schema = await import("@/db/schema");
  importer = await import("@/lib/import");
  transfers = await import("@/lib/server/transfers");
});

async function parseFixture(id: string) {
  const fixture = getBankFixture(id);
  const converted = await fileToCsv(readBankFixture(id), fixture.filename);
  const guess = guessSpec(converted.csv);
  const parsed = applyParserSpec(converted.csv, guess.spec);
  return { converted, guess, parsed };
}

const accountIds = new Map<string, string>();
function accountFor(account: BankFixtureAccount): string {
  const key = JSON.stringify(account);
  const known = accountIds.get(key);
  if (known) return known;
  const id = `acc-${accountIds.size + 1}`;
  dbModule
    .getDb()
    .insert(schema.accounts)
    .values({ id, ...account, createdAt: new Date().toISOString() })
    .run();
  accountIds.set(key, id);
  return id;
}

async function importFixture(id: string) {
  const fixture = getBankFixture(id);
  const { converted, parsed } = await parseFixture(id);
  const accountId = accountFor(fixture.account);
  const statementId = `st-${id}`;
  dbModule
    .getDb()
    .insert(schema.statements)
    .values({
      id: statementId,
      accountId,
      filename: fixture.filename,
      fileHash: `hash-${id}`,
      raw: converted.csv,
      createdAt: new Date().toISOString(),
    })
    .run();
  return importer.importParsedRows({
    statementId,
    accountId,
    currency: fixture.account.currency,
    rows: parsed.transactions,
    anomalies: parsed.anomalies,
  });
}

/** What the parser must read from each file without any hand-written spec. */
const EXPECTED: Record<string, { rows: number; sumCents: number; first: { postedAt: string; amountCents: number } }> = {
  "checking-2026-01": { rows: 9, sumCents: 105895, first: { postedAt: "2026-01-02", amountCents: -2340 } },
  "checking-2026-02": { rows: 5, sumCents: 143105, first: { postedAt: "2026-01-20", amountCents: -1200 } },
  "savings-2026-01": { rows: 3, sumCents: 17542, first: { postedAt: "2026-01-06", amountCents: 20000 } },
  "greek-windows-1253": { rows: 6, sumCents: 99500, first: { postedAt: "2026-01-04", amountCents: -320 } },
  "card-2026-01": { rows: 6, sumCents: 6542, first: { postedAt: "2026-01-09", amountCents: -5999 } },
};

describe("synthetic bank fixtures", () => {
  it("lists every committed fixture with a fake demo account", () => {
    expect(BANK_FIXTURES.map((fixture) => fixture.id).sort()).toEqual(Object.keys(EXPECTED).sort());
    for (const fixture of BANK_FIXTURES) {
      expect(fixture.account.person).toBe("Demo Person");
      expect(readBankFixture(fixture.id).length).toBeGreaterThan(0);
    }
    expect(() => getBankFixture("nope")).toThrow(/Unknown bank fixture/);
  });

  it.each(Object.entries(EXPECTED))("parses %s with the guessed spec and no blocking anomaly", async (id, expected) => {
    const { parsed } = await parseFixture(id);
    expect(hasBlockingAnomalies(parsed)).toBe(false);
    expect(parsed.anomalies).toEqual([]);
    expect(parsed.transactions).toHaveLength(expected.rows);
    expect(parsed.transactions[0]).toMatchObject(expected.first);
    expect(parsed.transactions.reduce((sum, row) => sum + row.amountCents, 0)).toBe(expected.sumCents);
    for (const row of parsed.transactions) expect(row.description).not.toBe("");
  });

  it("decodes the Greek file from windows-1253 and keeps the bank text verbatim", async () => {
    const raw = readBankFixture("greek-windows-1253");
    expect(raw.includes(Buffer.from("Ημερομηνία", "utf8"))).toBe(false); // really not UTF-8 on disk
    const { converted, guess, parsed } = await parseFixture("greek-windows-1253");
    expect(converted.encoding).toBe("windows-1253");
    expect(converted.csv).not.toContain("\uFFFD");
    expect(guess.spec).toMatchObject({
      delimiter: ";",
      dateFormat: "DD/MM/YYYY",
      decimalFormat: "comma",
      thousandsSeparator: "dot",
      columns: expect.objectContaining({ date: "Ημερομηνία", description: "Περιγραφή", amount: "Ποσό" }),
    });
    expect(parsed.transactions.find((row) => row.amountCents === 125000)?.description).toBe(
      "ΜΙΣΘΟΔΟΣΙΑ ΕΤΑΙΡΕΙΑ ΔΟΚΙΜΩΝ",
    );
  });

  it("reads debit and credit columns from the XLSX and the semicolon CSV", async () => {
    const card = await parseFixture("card-2026-01");
    expect(card.converted.source).toBe("xlsx");
    expect(card.guess.spec.columns).toMatchObject({ debit: "Debit", credit: "Credit" });
    expect(card.parsed.transactions.map((row) => row.amountCents)).toEqual([-5999, -999, -999, 10000, 5999, -1460]);

    const savings = await parseFixture("savings-2026-01");
    expect(savings.guess.spec.columns).toMatchObject({ debit: "Debit", credit: "Credit" });
    expect(savings.parsed.transactions.map((row) => row.amountCents)).toEqual([20000, -2500, 42]);
  });

  it("imports every fixture in order: duplicates skipped, overlap suspects flagged, transfers paired", async () => {
    const reports = new Map<string, Awaited<ReturnType<typeof importFixture>>>();
    for (const fixture of BANK_FIXTURES) reports.set(fixture.id, await importFixture(fixture.id));

    expect(reports.get("checking-2026-01")).toMatchObject({ total: 9, added: 8, exactDuplicates: 1, suspects: [] });
    const overlap = reports.get("checking-2026-02")!;
    expect(overlap).toMatchObject({ total: 5, added: 3, exactDuplicates: 2 });
    expect(overlap.suspects).toHaveLength(1);
    expect(overlap.suspects[0]).toMatchObject({
      description: "CARD PAYMENT PAPER CORNER",
      existingDescription: "CARD PAYMENT BOOK NOOK",
      amountCents: -1200,
    });
    expect(reports.get("savings-2026-01")).toMatchObject({ total: 3, added: 3, exactDuplicates: 0 });
    expect(reports.get("greek-windows-1253")).toMatchObject({ total: 6, added: 5, exactDuplicates: 1 });
    expect(reports.get("card-2026-01")).toMatchObject({ total: 6, added: 5, exactDuplicates: 1 });

    // Re-importing the same file adds nothing.
    const again = importer.importParsedRows({
      statementId: "st-checking-2026-01",
      accountId: accountFor(getBankFixture("checking-2026-01").account),
      currency: "EUR",
      rows: (await parseFixture("checking-2026-01")).parsed.transactions,
      anomalies: [],
    });
    expect(again).toMatchObject({ added: 0, exactDuplicates: 9 });

    const pairs = transfers
      .loadTransferSuggestions()
      .map((pair) => `${pair.debit.description} -> ${pair.credit.description}`)
      .sort();
    expect(pairs).toEqual([
      "TRANSFER TO CARD WALLET -> TOP UP FROM CHECKING",
      "TRANSFER TO SAVINGS 0000 -> TRANSFER FROM CHECKING 0000",
    ]);
  });
});
