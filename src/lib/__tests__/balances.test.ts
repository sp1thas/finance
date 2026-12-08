import { beforeAll, describe, expect, it } from "vitest";
import { readBankFixture } from "@/lib/fixtures/statements";
import { jsonRequest, ORIGIN, readBody, routeParams, useTempHome } from "./helpers";

/** Statement balances and reconciliation through the routes and the accounts overview. Synthetic data only. */
let accountsRoute: typeof import("@/app/api/accounts/route");
let statementsRoute: typeof import("@/app/api/statements/route");
let statementById: typeof import("@/app/api/statements/[id]/route");
let importRoute: typeof import("@/app/api/import/route");
let overview: typeof import("@/lib/server/accounts");
let balances: typeof import("@/lib/server/balances");
let dbModule: typeof import("@/db");
let schema: typeof import("@/db/schema");
let orm: typeof import("drizzle-orm");

beforeAll(async () => {
  useTempHome("balances");
  accountsRoute = await import("@/app/api/accounts/route");
  statementsRoute = await import("@/app/api/statements/route");
  statementById = await import("@/app/api/statements/[id]/route");
  importRoute = await import("@/app/api/import/route");
  overview = await import("@/lib/server/accounts");
  balances = await import("@/lib/server/balances");
  dbModule = await import("@/db");
  schema = await import("@/db/schema");
  orm = await import("drizzle-orm");
});

type Balances = { openingCents: number | null; closingCents: number | null; source: string | null };

async function createAccount(type: string): Promise<string> {
  const response = await accountsRoute.POST(
    jsonRequest("POST", "/api/accounts", { org: "Example Bank", person: "Tester", type }),
  );
  return (await readBody<{ account: { id: string } }>(response)).account.id;
}

async function uploadAndImport(bytes: Buffer | string, filename: string, accountId: string) {
  const form = new FormData();
  form.set("file", new File([typeof bytes === "string" ? bytes : new Uint8Array(bytes)], filename));
  form.set("accountId", accountId);
  const uploaded = await readBody<{ statementId: string; guess: { spec: unknown } }>(
    await statementsRoute.POST(new Request(`${ORIGIN}/api/statements`, { method: "POST", body: form })),
  );
  const response = await importRoute.POST(
    jsonRequest("POST", "/api/import", { statementId: uploaded.statementId, prompt: "Parser", spec: uploaded.guess.spec }),
  );
  expect(response.status).toBe(200);
  const body = await readBody<{ balances: Balances }>(response);
  return { statementId: uploaded.statementId, balances: body.balances };
}

function patch(id: string, body: unknown) {
  return statementById.PATCH(jsonRequest("PATCH", `/api/statements/${id}`, body), routeParams({ id }));
}

function account(id: string) {
  const found = overview.loadAccountsOverview().find((candidate) => candidate.id === id);
  if (!found) throw new Error("account missing");
  return found;
}

function reconciliationOf(accountId: string, statementId: string) {
  return account(accountId).statements.find((statement) => statement.id === statementId)?.reconciliation;
}

describe("statement balances", () => {
  let checking: string;
  let january: string;

  beforeAll(async () => {
    checking = await createAccount("checking");
    const imported = await uploadAndImport(readBankFixture("checking-2026-01"), "jan.csv", checking);
    january = imported.statementId;
    // The file's balance column runs from 1,000.00 to 2,058.95 consistently.
    expect(imported.balances).toEqual({ openingCents: 100000, closingCents: 205895, source: "file" });
  });

  it("flags a statement whose ledger rows do not add up to its balance change", () => {
    // The fixture repeats a 30.00 tram pass on the same day; dedup keeps one, so the ledger is 30.00 short of the bank.
    expect(reconciliationOf(checking, january)).toMatchObject({
      status: "mismatch",
      expectedChangeCents: 105895,
      movementCents: 108895,
      differenceCents: 3000,
    });
    expect(account(checking).reconciliation).toMatchObject({ mismatches: 1, balanceCents: 205895 });
  });

  it("lets the owner type balances, and clear them", async () => {
    const response = await patch(january, { openingCents: 100000, closingCents: 208895 });
    expect(response.status).toBe(200);
    expect(await readBody(response)).toEqual({ openingCents: 100000, closingCents: 208895, source: "manual" });
    expect(reconciliationOf(checking, january)).toMatchObject({ status: "ok", differenceCents: 0 });

    // A later auto-fill never overwrites what the owner typed.
    expect(balances.autofillStatementBalances(january, [{ amountCents: 1, balanceCents: 1 }])).toEqual({
      openingCents: 100000,
      closingCents: 208895,
      source: "manual",
    });

    const cleared = await patch(january, { openingCents: null, closingCents: null });
    expect(await readBody(cleared)).toEqual({ openingCents: null, closingCents: null, source: null });
    expect(reconciliationOf(checking, january)).toMatchObject({ status: "incomplete", runningBalanceCents: null });
  });

  it("rejects bad balances", async () => {
    expect((await patch(january, { openingCents: 10.5, closingCents: null })).status).toBe(422);
    expect((await patch(january, { openingCents: 1e15, closingCents: null })).status).toBe(422);
    expect((await patch(january, { openingCents: "100" })).status).toBe(422);
    expect((await patch("missing", { openingCents: 1, closingCents: 2 })).status).toBe(404);
    expect(() => balances.setStatementBalances(january, { openingCents: 0.5, closingCents: null })).toThrow(
      "whole cents",
    );
  });

  it("flags a gap between one statement's closing balance and the next opening balance", async () => {
    const savings = await createAccount("savings");
    const march = await uploadAndImport(
      "Date,Description,Amount,Balance\n2026-03-02,INTEREST,1.50,501.50\n2026-03-20,TOP UP,100.00,601.50\n",
      "march.csv",
      savings,
    );
    const april = await uploadAndImport(
      "Date,Description,Amount,Balance\n2026-04-03,TOP UP,50.00,661.50\n2026-04-22,WITHDRAWAL,-20.00,641.50\n",
      "april.csv",
      savings,
    );
    expect(march.balances).toMatchObject({ openingCents: 50000, closingCents: 60150 });
    expect(april.balances).toMatchObject({ openingCents: 61150, closingCents: 64150 });

    const result = account(savings).reconciliation;
    expect(result?.statements.map((statement) => [statement.id, statement.status, statement.gapCents])).toEqual([
      [march.statementId, "ok", null],
      [april.statementId, "ok", 1000],
    ]);
    expect(result).toMatchObject({ gaps: 1, mismatches: 0, balanceCents: 64150, balanceDate: "2026-04-22" });
  });

  it("falls back to the statement's own rows when its parser is gone", async () => {
    const card = await createAccount("card");
    const imported = await uploadAndImport(
      "Date,Description,Amount,Balance\n2026-05-04,SHOP,-10.00,90.00\n2026-05-09,REFUND,2.50,92.50\n",
      "may.csv",
      card,
    );
    const db = dbModule.getDb();
    db.update(schema.statements)
      .set({ parserId: null })
      .where(orm.eq(schema.statements.id, imported.statementId))
      .run();
    expect(reconciliationOf(card, imported.statementId)).toMatchObject({
      status: "ok",
      movementCents: -750,
      periodStart: "2026-05-04",
      periodEnd: "2026-05-09",
    });
  });

  it("leaves balances empty when the file has no consistent balance column", async () => {
    const wallet = await createAccount("wallet");
    const imported = await uploadAndImport(
      "Date,Description,Amount,Balance\n2026-06-01,SHOP,-10.00,90.00\n2026-06-02,SHOP TWO,-5.00,80.00\n",
      "june.csv",
      wallet,
    );
    expect(imported.balances).toEqual({ openingCents: null, closingCents: null, source: null });
    expect(account(wallet).reconciliation).toMatchObject({ mismatches: 0, gaps: 0, balanceCents: null });
  });
});
