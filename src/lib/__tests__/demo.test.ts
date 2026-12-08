import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readBankFixture } from "@/lib/fixtures/statements";
import { readBody, useTempHome } from "./helpers";

/** "Load demo data", the first-run checklist and one-action removal, from a clean database. */
let route: typeof import("@/app/api/demo/route");
let demo: typeof import("@/lib/server/demo");
let onboarding: typeof import("@/lib/server/onboarding");
let overview: typeof import("@/lib/server/accounts");
let imports: typeof import("@/lib/server/imports");
let transfers: typeof import("@/lib/server/transfers");
let categories: typeof import("@/lib/server/categories");
let fixturesDemo: typeof import("@/lib/fixtures/demo");
let dbModule: typeof import("@/db");
let schema: typeof import("@/db/schema");
let orm: typeof import("drizzle-orm");

beforeAll(async () => {
  useTempHome("demo");
  route = await import("@/app/api/demo/route");
  demo = await import("@/lib/server/demo");
  onboarding = await import("@/lib/server/onboarding");
  overview = await import("@/lib/server/accounts");
  imports = await import("@/lib/server/imports");
  transfers = await import("@/lib/server/transfers");
  categories = await import("@/lib/server/categories");
  fixturesDemo = await import("@/lib/fixtures/demo");
  dbModule = await import("@/db");
  schema = await import("@/db/schema");
  orm = await import("drizzle-orm");
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.LLM_BASE_URL;
});

const db = () => dbModule.getDb();

function steps() {
  return Object.fromEntries(onboarding.onboardingStatus().steps.map((step) => [step.id, step.done]));
}

/** A statement the owner uploads themselves, through the same import code. */
async function importOwn(accountId: string, filename: string, csv: string) {
  const converted = await imports.convertUpload(Buffer.from(csv), filename);
  const stored = imports.storeStatement({ accountId, filename, converted });
  const spec = stored.guess.spec;
  return { stored, outcome: imports.importStatement({ statementId: stored.statementId, prompt: "Own parser", spec }) };
}

function createOwnAccount(id: string, org: string) {
  db()
    .insert(schema.accounts)
    .values({ id, org, person: "Owner", type: "checking", currency: "EUR", createdAt: new Date().toISOString() })
    .run();
}

describe("demo categories", () => {
  it("point only at leaf categories that exist", () => {
    const leaves = new Set(categories.terminalCategories().map((category) => category.path));
    for (const entry of fixturesDemo.DEMO_CATEGORIES) expect(leaves.has(entry.categoryPath), entry.categoryPath).toBe(true);
    expect(fixturesDemo.demoCategoryFor("REFUND GADGET SHOP")).toBe("Income:Refunds");
    expect(fixturesDemo.demoCategoryFor("ONLINE ORDER GADGET SHOP")).toMatch(/^Expenses:/);
    expect(fixturesDemo.demoCategoryFor("SOMETHING ELSE")).toBeNull();
  });
});

describe("first run", () => {
  it("starts with an empty checklist and no demo", () => {
    expect(steps()).toEqual({ account: false, ai: false, import: false });
    expect(onboarding.onboardingStatus()).toMatchObject({ complete: false, demoLoaded: false });
    expect(demo.isDemoLoaded()).toBe(false);
    expect(overview.loadAccountsOverview()).toEqual([]);
  });

  it("ticks the model step for an OpenRouter key or a local endpoint", () => {
    process.env.OPENROUTER_API_KEY = "test-key";
    expect(steps().ai).toBe(true);
    delete process.env.OPENROUTER_API_KEY;
    expect(steps().ai).toBe(false);
    process.env.LLM_BASE_URL = "http://127.0.0.1:11434/v1";
    expect(steps().ai).toBe(true);
  });

  it("removing when nothing is loaded is a no-op", async () => {
    const response = await route.DELETE();
    expect(await readBody(response)).toEqual({ accounts: 0, statements: 0, transactions: 0, keptAccounts: 0 });
  });
});

describe("load demo data", () => {
  it("imports every fixture without an API key or any network call", async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error("no network in the demo");
    });
    vi.stubGlobal("fetch", fetchSpy);

    const response = await route.POST();
    expect(response.status).toBe(201);
    const summary = await readBody<{ accounts: number; statements: number; transactions: number; categorised: number }>(
      response,
    );
    expect(summary).toMatchObject({ accounts: 4, statements: 5, transactions: 24 });
    expect(summary.categorised).toBeGreaterThanOrEqual(15);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(demo.isDemoLoaded()).toBe(true);
  });

  it("labels every account and statement as demo and goes through the real parser approval", () => {
    const accountRows = db().select().from(schema.accounts).all();
    expect(accountRows).toHaveLength(4);
    expect(accountRows.every((row) => row.isDemo)).toBe(true);
    expect(categories.accountLabel(accountRows[0])).toMatch(/\(demo\)$/);

    const statementRows = db().select().from(schema.statements).all();
    expect(statementRows).toHaveLength(5);
    expect(statementRows.every((row) => row.isDemo && row.status === "imported" && row.parserId)).toBe(true);

    // The February export reuses January's approved parser instead of adding a version.
    const parserRows = db().select().from(schema.parsers).where(orm.eq(schema.parsers.accountId, "demo-checking")).all();
    expect(parserRows).toHaveLength(1);
    expect(parserRows[0].status).toBe("approved");
  });

  it("pre-categorises as suggestions for the owner to approve, and leaves transfers for pairing", () => {
    const rows = db().select().from(schema.transactions).all();
    const suggested = rows.filter((row) => row.status === "suggested");
    expect(suggested.length).toBeGreaterThanOrEqual(15);
    expect(suggested.every((row) => row.source === "demo" && row.categoryId)).toBe(true);
    expect(rows.filter((row) => row.status === "approved")).toEqual([]);
    expect(db().select().from(schema.rules).all()).toEqual([]);

    const pairs = transfers.loadTransferSuggestions().map((pair) => pair.debit.description).sort();
    expect(pairs).toEqual(["TRANSFER TO CARD WALLET", "TRANSFER TO SAVINGS 0000"]);
  });

  it("does not count towards the checklist and refuses to load twice", async () => {
    expect(steps()).toMatchObject({ account: false, import: false });
    expect(onboarding.onboardingStatus().demoLoaded).toBe(true);

    const again = await route.POST();
    expect(again.status).toBe(409);
    expect((await readBody<{ error: string }>(again)).error).toMatch(/already loaded/);
  });

  it("shows demo accounts with their statements and row counts", () => {
    const accounts = overview.loadAccountsOverview();
    const checking = accounts.find((account) => account.id === "demo-checking")!;
    expect(checking).toMatchObject({ isDemo: true, transactionCount: 11 });
    expect(checking.statements).toHaveLength(2);
    expect(checking.statements.every((statement) => statement.isDemo)).toBe(true);
    expect(checking.statements.map((statement) => statement.transactionCount).sort()).toEqual([3, 8]);
  });
});

describe("remove demo data", () => {
  let ownLegId = "";
  let ownStatementOnDemoAccount = "";

  it("records the owner's progress next to the demo", async () => {
    createOwnAccount("own-checking", "Own Bank");
    const { outcome } = await importOwn(
      "own-checking",
      "own.csv",
      "Date,Description,Amount\n2026-03-01,OWN SALARY,900.00\n2026-03-02,OWN GROCER,-12.00\n2026-03-03,FROM DEMO WALLET,55.00\n",
    );
    expect(outcome.report.added).toBe(3);
    expect(steps()).toEqual({ account: true, ai: false, import: true });

    // A statement the owner put into a demo account: it must survive the removal.
    const card = await importOwn("demo-card", "card-own.csv", "Date,Description,Amount\n2026-03-05,OWN CARD SPEND,-7.00\n");
    ownStatementOnDemoAccount = card.stored.statementId;

    // A confirmed transfer between a demo leg and an own leg, and one between two demo legs.
    const legs = db().select().from(schema.transactions).all();
    const demoDebit = legs.find((row) => row.description === "STANDING ORDER HOLIDAY POT")!;
    const ownCredit = legs.find((row) => row.description === "FROM DEMO WALLET")!;
    ownLegId = ownCredit.id;
    expect(transfers.confirmTransfer({ debitId: demoDebit.id, creditId: ownCredit.id })).toMatchObject({ ok: true });
    const suggestion = transfers.loadTransferSuggestions()[0];
    expect(transfers.confirmTransfer({ debitId: suggestion.debit.id, creditId: suggestion.credit.id })).toMatchObject({
      ok: true,
    });
    const other = transfers.loadTransferSuggestions()[0];
    expect(transfers.dismissTransfer(other.debit.id, other.credit.id)).toBe(true);
  });

  it("deletes only demo data in one action", async () => {
    const response = await route.DELETE();
    expect(response.status).toBe(200);
    expect(await readBody(response)).toEqual({ accounts: 3, statements: 5, transactions: 24, keptAccounts: 1 });

    const accountRows = db().select().from(schema.accounts).all();
    expect(accountRows.map((row) => row.id).sort()).toEqual(["demo-card", "own-checking"]);
    expect(accountRows.every((row) => !row.isDemo)).toBe(true);
    expect(db().select().from(schema.statements).all().map((row) => row.id).sort()).toHaveLength(2);
    expect(db().select().from(schema.statements).where(orm.eq(schema.statements.id, ownStatementOnDemoAccount)).get()).toBeTruthy();

    const remaining = db().select().from(schema.transactions).all();
    expect(remaining.map((row) => row.description).sort()).toEqual([
      "FROM DEMO WALLET",
      "OWN CARD SPEND",
      "OWN GROCER",
      "OWN SALARY",
    ]);
    // The own leg of the broken transfer is released, ready to be paired again.
    expect(remaining.find((row) => row.id === ownLegId)).toMatchObject({
      transferId: null,
      status: "uncategorized",
      categoryPath: null,
    });
    expect(db().select().from(schema.transfers).all()).toEqual([]);
    const ids = new Set(remaining.map((row) => row.id));
    expect(db().select().from(schema.decisions).all().every((row) => ids.has(row.transactionId))).toBe(true);
    expect(demo.isDemoLoaded()).toBe(false);
    expect(onboarding.onboardingStatus().demoLoaded).toBe(false);
  });

  it("refuses to reload over an account with the demo's identity", async () => {
    const response = await route.POST();
    expect(response.status).toBe(409);
    expect((await readBody<{ error: string }>(response)).error).toMatch(/already have an account/);
  });

  it("refuses to reload when a demo file is already one of the owner's statements", async () => {
    db().delete(schema.accounts).where(orm.eq(schema.accounts.id, "demo-card")).run();
    const converted = await imports.convertUpload(readBankFixture("savings-2026-01"), "savings.csv");
    imports.storeStatement({ accountId: "own-checking", filename: "savings.csv", converted });
    await expect(demo.loadDemoData()).rejects.toThrow(/already in your ledger/);
    expect(demo.isDemoLoaded()).toBe(false);
  });

  it("rolls back what it created when the load fails half-way", async () => {
    db().delete(schema.statements).run();
    // An own account squatting on a demo id makes the insert fail after the first demo account.
    db()
      .insert(schema.accounts)
      .values({ id: "demo-savings", org: "Squatter", person: "Owner", type: "x", currency: "EUR", createdAt: "2026-01-01" })
      .run();
    await expect(demo.loadDemoData()).rejects.toThrow();
    expect(demo.isDemoLoaded()).toBe(false);
    expect(db().select().from(schema.accounts).all().map((row) => row.id).sort()).toEqual(["demo-savings", "own-checking"]);
  });
});
