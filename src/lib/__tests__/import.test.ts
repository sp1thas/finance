import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { ParsedTransaction } from "@/lib/parser/apply";
import { useTempHome } from "./helpers";

let db: ReturnType<typeof import("@/db").getDb>;
let schema: typeof import("@/db/schema");
let importer: typeof import("@/lib/import");
let rulesApi: typeof import("@/lib/server/rules");
let txApi: typeof import("@/lib/server/transactions");
let paths: string[];

beforeAll(async () => {
  useTempHome("import");
  db = (await import("@/db")).getDb();
  schema = await import("@/db/schema");
  importer = await import("@/lib/import");
  rulesApi = await import("@/lib/server/rules");
  txApi = await import("@/lib/server/transactions");
  paths = (await import("@/lib/server/categories")).terminalCategories().map((category) => category.path);
  const now = new Date().toISOString();
  for (const id of ["acc-a", "acc-b"]) {
    db.insert(schema.accounts).values({ id, org: "Example Bank", person: "Demo Person", type: id, currency: "EUR", createdAt: now }).run();
  }
});

let rowNumber = 0;
function row(postedAt: string, amountCents: number, description: string, extra: Partial<ParsedTransaction> = {}): ParsedTransaction {
  rowNumber += 1;
  return {
    rowNumber,
    postedAt,
    valueDate: null,
    amountCents,
    currency: "",
    description,
    counterparty: description,
    balanceCents: null,
    raw: [],
    ...extra,
  };
}

let statementCount = 0;
function run(accountId: string, rows: ParsedTransaction[]) {
  statementCount += 1;
  const statementId = `st-${statementCount}`;
  db.insert(schema.statements)
    .values({ id: statementId, accountId, filename: `${statementId}.csv`, fileHash: statementId, raw: "", createdAt: new Date().toISOString() })
    .run();
  return importer.importParsedRows({ statementId, accountId, currency: "EUR", rows, anomalies: [] });
}

const byDescription = (description: string) =>
  db.select().from(schema.transactions).where(eq(schema.transactions.description, description)).all();

describe("importParsedRows", () => {
  it("inserts rows with an id, fingerprint, statement link and account currency", () => {
    const report = run("acc-a", [row("2026-01-02", -2340, "CARD PAYMENT CORNER GROCER", { currency: "" }), row("2026-01-03", 500, "REFUND", { currency: "USD" })]);
    expect(report).toMatchObject({ total: 2, added: 2, exactDuplicates: 0, tombstoned: 0, ruleMatched: 0, memorySuggested: 0 });
    const [grocer] = byDescription("CARD PAYMENT CORNER GROCER");
    expect(grocer.id).toMatch(/^[0-9A-Z]{26}$/);
    expect(grocer.fingerprint).toBeTruthy();
    expect(grocer).toMatchObject({ currency: "EUR", status: "uncategorized", statementId: report.statementId, accountId: "acc-a" });
    expect(byDescription("REFUND")[0].currency).toBe("USD");
  });

  it("skips exact duplicates per account but not across accounts", () => {
    const again = run("acc-a", [row("2026-01-02", -2340, "card payment  corner grocer")]);
    expect(again).toMatchObject({ added: 0, exactDuplicates: 1 });
    const other = run("acc-b", [row("2026-01-02", -2340, "CARD PAYMENT CORNER GROCER")]);
    expect(other).toMatchObject({ added: 1, exactDuplicates: 0 });
  });

  it("inserts a same-day same-amount row with other text and reports it as a suspect", () => {
    const report = run("acc-a", [row("2026-01-02", -2340, "CARD PAYMENT OTHER SHOP")]);
    expect(report.added).toBe(1);
    expect(report.suspects).toEqual([
      expect.objectContaining({ description: "CARD PAYMENT OTHER SHOP", existingDescription: "CARD PAYMENT CORNER GROCER", amountCents: -2340 }),
    ]);
    expect(byDescription("CARD PAYMENT OTHER SHOP")).toHaveLength(1);
  });

  it("never brings back a deleted (tombstoned) row", () => {
    run("acc-a", [row("2026-01-04", -999, "CARD PAYMENT DELETE ME")]);
    expect(txApi.deleteTransaction(byDescription("CARD PAYMENT DELETE ME")[0].id)).toBe(true);
    const report = run("acc-a", [row("2026-01-04", -999, "CARD PAYMENT DELETE ME")]);
    expect(report).toMatchObject({ added: 0, tombstoned: 1 });
    expect(byDescription("CARD PAYMENT DELETE ME")).toHaveLength(0);
  });

  it("applies only approved rules, in order, and counts their hits", () => {
    const target = paths[0];
    const proposed = rulesApi.createRule({
      promptText: "Tram passes are transport",
      matcher: { all: [{ field: "description", op: "contains", value: "tram" }], any: [] },
      categoryPath: paths[1],
      status: "proposed",
      provenance: "user",
    })!;
    const approved = rulesApi.createRule({
      promptText: "Tram passes are transport",
      matcher: { all: [{ field: "description", op: "contains", value: "tram pass" }], any: [] },
      categoryPath: target,
      status: "approved",
      provenance: "user",
    })!;
    // A stored matcher that no longer validates is skipped, not fatal.
    db.insert(schema.rules)
      .values({ ...db.select().from(schema.rules).where(eq(schema.rules.id, approved.id)).get()!, id: "broken", matcher: '{"all":[]}', priority: 0 })
      .run();

    const report = run("acc-a", [row("2026-01-08", -3000, "CARD PAYMENT TRAM PASS"), row("2026-01-09", -3000, "CARD PAYMENT TRAM PASS 2")]);
    expect(report.ruleMatched).toBe(2);
    const [tram] = byDescription("CARD PAYMENT TRAM PASS");
    expect(tram).toMatchObject({ status: "approved", source: "rule", ruleId: approved.id, categoryPath: target, confidence: 0.99 });
    const stored = db.select().from(schema.rules).where(eq(schema.rules.id, approved.id)).get()!;
    expect(stored.hitCount).toBe(2);
    expect(stored.lastMatchedAt).not.toBeNull();
    expect(db.select().from(schema.rules).where(eq(schema.rules.id, proposed.id)).get()!.hitCount).toBe(0);
  });

  it("suggests from merchant memory only after three approvals with a clear majority", () => {
    const path = paths[2];
    const days = ["2026-02-01", "2026-02-02", "2026-02-03"];
    run("acc-a", days.slice(0, 2).map((day) => row(day, -450, "SAMPLE CAFE")));
    for (const tx of byDescription("SAMPLE CAFE")) txApi.categorizeTransaction({ transactionId: tx.id, categoryPath: path });

    // Two approvals are not enough.
    expect(run("acc-a", [row("2026-02-10", -460, "SAMPLE CAFE")]).memorySuggested).toBe(0);
    const third = byDescription("SAMPLE CAFE").find((tx) => tx.status !== "approved")!;
    txApi.categorizeTransaction({ transactionId: third.id, categoryPath: path });

    const report = run("acc-a", [row("2026-02-11", -470, "SAMPLE CAFE")]);
    expect(report.memorySuggested).toBe(1);
    const suggested = byDescription("SAMPLE CAFE").find((tx) => tx.postedAt === "2026-02-11")!;
    expect(suggested).toMatchObject({ status: "suggested", source: "memory", categoryPath: path });
    expect(suggested.confidence).toBeGreaterThan(0.9);
    expect(suggested.reason).toMatch(/3 earlier/);

    // Memory is per account.
    expect(run("acc-b", [row("2026-02-11", -470, "SAMPLE CAFE")]).memorySuggested).toBe(0);
  });

  it("does not suggest when the merchant's history is split", () => {
    run("acc-a", ["2026-03-01", "2026-03-02", "2026-03-03", "2026-03-04"].map((day) => row(day, -100, "SPLIT SHOP")));
    const rows = byDescription("SPLIT SHOP");
    rows.forEach((tx, index) => txApi.categorizeTransaction({ transactionId: tx.id, categoryPath: index < 2 ? paths[3] : paths[4] }));
    expect(run("acc-a", [row("2026-03-09", -100, "SPLIT SHOP")]).memorySuggested).toBe(0);
  });

  it("handles an empty file", () => {
    expect(run("acc-a", [])).toMatchObject({ total: 0, added: 0, suspects: [] });
  });
});
