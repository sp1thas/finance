import { beforeAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { readBankFixture } from "@/lib/fixtures/statements";
import { jsonRequest, ORIGIN, readBody, routeParams, useTempHome } from "./helpers";

/** Import undo, and the sheet and encoding pickers, through the route handlers. */
let accountsRoute: typeof import("@/app/api/accounts/route");
let statementsRoute: typeof import("@/app/api/statements/route");
let statementById: typeof import("@/app/api/statements/[id]/route");
let importRoute: typeof import("@/app/api/import/route");
let transfers: typeof import("@/lib/server/transfers");
let analytics: typeof import("@/lib/server/analytics");
let aggregate: typeof import("@/lib/analytics/aggregate");
let dbModule: typeof import("@/db");
let schema: typeof import("@/db/schema");
let orm: typeof import("drizzle-orm");

beforeAll(async () => {
  useTempHome("statement-delete");
  accountsRoute = await import("@/app/api/accounts/route");
  statementsRoute = await import("@/app/api/statements/route");
  statementById = await import("@/app/api/statements/[id]/route");
  importRoute = await import("@/app/api/import/route");
  transfers = await import("@/lib/server/transfers");
  analytics = await import("@/lib/server/analytics");
  aggregate = await import("@/lib/analytics/aggregate");
  dbModule = await import("@/db");
  schema = await import("@/db/schema");
  orm = await import("drizzle-orm");
});

const db = () => dbModule.getDb();

type Upload = {
  statementId: string;
  duplicate: boolean;
  alreadyImported: boolean;
  source: string;
  sheetName: string | null;
  sheets: string[];
  encoding: string | null;
  header: string[];
  guess: { spec: Record<string, unknown>; sampleRows: string[][] };
  approvedParser: { spec: Record<string, unknown> } | null;
};

async function createAccount(org: string, type: string): Promise<string> {
  const response = await accountsRoute.POST(jsonRequest("POST", "/api/accounts", { org, person: "Tester", type }));
  return (await readBody<{ account: { id: string } }>(response)).account.id;
}

function upload(bytes: Buffer | string, filename: string, accountId: string, fields: Record<string, string> = {}) {
  const form = new FormData();
  form.set("file", new File([typeof bytes === "string" ? bytes : new Uint8Array(bytes)], filename));
  form.set("accountId", accountId);
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return statementsRoute.POST(new Request(`${ORIGIN}/api/statements`, { method: "POST", body: form }));
}

async function uploadAndImport(bytes: Buffer | string, filename: string, accountId: string) {
  const uploaded = await readBody<Upload>(await upload(bytes, filename, accountId));
  const spec = uploaded.approvedParser?.spec ?? uploaded.guess.spec;
  const response = await importRoute.POST(
    jsonRequest("POST", "/api/import", { statementId: uploaded.statementId, prompt: "Parser", spec }),
  );
  expect(response.status).toBe(200);
  const body = await readBody<{ report: { added: number; exactDuplicates: number } }>(response);
  return { statementId: uploaded.statementId, report: body.report };
}

function remove(id: string) {
  return statementById.DELETE(jsonRequest("DELETE", `/api/statements/${id}`), routeParams({ id }));
}

function januaryTotals() {
  const rows = analytics.loadAnalyticsRows({ from: "2026-01-01", to: "2026-01-31", previousFrom: "2025-12-01" });
  return {
    rows,
    totals: aggregate.aggregate(rows, {
      from: "2026-01-01",
      to: "2026-01-31",
      previousFrom: "2025-12-01",
      granularity: "month",
      depth: "division",
      stackBy: "category",
      scope: "all",
      consumptionOnly: false,
    }).totals,
  };
}

const descriptionsOf = (statementId: string) =>
  db()
    .select({ description: schema.transactions.description })
    .from(schema.transactions)
    .where(orm.eq(schema.transactions.statementId, statementId))
    .all()
    .map((row) => row.description)
    .sort();

describe("deleting a statement (import undo)", () => {
  let checking = "";
  let savings = "";
  let january = "";
  let february = "";
  let savingsStatement = "";
  let savingsLeg = "";

  it("sets up two overlapping exports, a transfer, a decision and a rule", async () => {
    checking = await createAccount("Undo Bank", "checking");
    savings = await createAccount("Undo Bank", "savings");
    january = (await uploadAndImport(readBankFixture("checking-2026-01"), "jan.csv", checking)).statementId;
    const feb = await uploadAndImport(readBankFixture("checking-2026-02"), "feb.csv", checking);
    february = feb.statementId;
    expect(feb.report).toMatchObject({ added: 3, exactDuplicates: 2 });
    savingsStatement = (await uploadAndImport(readBankFixture("savings-2026-01"), "savings.csv", savings)).statementId;

    const pair = transfers.loadTransferSuggestions().find((suggestion) => suggestion.credit.accountId === savings)!;
    savingsLeg = pair.credit.id;
    expect(transfers.confirmTransfer({ debitId: pair.debit.id, creditId: pair.credit.id })).toMatchObject({ ok: true });

    const payroll = db()
      .select()
      .from(schema.transactions)
      .where(orm.eq(schema.transactions.description, "ACME PAYROLL JANUARY"))
      .get()!;
    const now = new Date().toISOString();
    db()
      .insert(schema.decisions)
      .values({ id: "dec-payroll", transactionId: payroll.id, action: "approved", categoryPath: "Income:Salary:Net-salary", createdAt: now })
      .run();
    db()
      .insert(schema.rules)
      .values({
        id: "rule-payroll",
        promptText: "Payroll is salary",
        matcher: JSON.stringify({ descriptionContains: ["PAYROLL"] }),
        categoryPath: "Income:Salary:Net-salary",
        status: "proposed",
        provenance: "from-transaction",
        sourceTransactionId: payroll.id,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });

  it("removes the statement's rows, restores overlap rows, releases transfer legs and updates analytics", async () => {
    const before = januaryTotals();
    expect(before.rows.some((row) => row.postedAt === "2026-01-05" && row.amountCents === 150000)).toBe(true);

    const response = await remove(january);
    expect(response.status).toBe(200);
    expect(await readBody(response)).toEqual({
      statementId: january,
      filename: "jan.csv",
      deleted: 8,
      restored: 2,
      releasedTransferLegs: 1,
    });

    expect(db().select().from(schema.statements).where(orm.eq(schema.statements.id, january)).get()).toBeUndefined();
    expect(descriptionsOf(january)).toEqual([]);
    // The February export's rows that had been skipped as duplicates of January now live under it.
    expect(descriptionsOf(february)).toEqual([
      "ACME PAYROLL FEBRUARY",
      "CARD PAYMENT BOOK NOOK",
      "CARD PAYMENT CORNER GROCER",
      "CARD PAYMENT PAPER CORNER",
      "CARD PAYMENT SAMPLE CAFE",
    ]);

    // The savings leg of the broken transfer is uncategorised again and the pair is gone.
    expect(db().select().from(schema.transactions).where(orm.eq(schema.transactions.id, savingsLeg)).get()).toMatchObject({
      transferId: null,
      status: "uncategorized",
      categoryPath: null,
    });
    expect(db().select().from(schema.transfers).all()).toEqual([]);
    expect(db().select().from(schema.decisions).where(orm.eq(schema.decisions.id, "dec-payroll")).get()).toBeUndefined();
    expect(db().select().from(schema.rules).where(orm.eq(schema.rules.id, "rule-payroll")).get()).toMatchObject({
      sourceTransactionId: null,
    });

    const after = januaryTotals();
    expect(after.rows.some((row) => row.postedAt === "2026-01-05" && row.amountCents === 150000)).toBe(false);
    expect(after.rows).toHaveLength(before.rows.length - 8 + 2);
    expect(after.totals.count).toBeLessThan(before.totals.count);
    expect(after.totals.internalTransferCount).toBe(0);
    expect(before.totals.internalTransferCount).toBeGreaterThan(0);
  });

  it("lets the same file be uploaded and imported again, deduped against what is left", async () => {
    const again = await uploadAndImport(readBankFixture("checking-2026-01"), "jan.csv", checking);
    expect(again.report).toMatchObject({ added: 6, exactDuplicates: 3 });
  });

  it("answers 404 for an unknown statement and deletes a statement that was never imported", async () => {
    expect((await remove("missing")).status).toBe(404);
    const pending = await readBody<Upload>(await upload("Date,Description,Amount\n2026-04-01,PENDING,-1.00\n", "p.csv", savings));
    expect(await readBody(await remove(pending.statementId))).toMatchObject({ deleted: 0, restored: 0 });
    expect(db().select().from(schema.statements).where(orm.eq(schema.statements.id, savingsStatement)).get()).toBeTruthy();
  });
});

async function workbook(sheets: Record<string, (string | number)[][]>): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  for (const [name, rows] of Object.entries(sheets)) {
    const sheet = book.addWorksheet(name);
    for (const row of rows) sheet.addRow(row);
  }
  return Buffer.from((await book.xlsx.writeBuffer()) as ArrayBuffer);
}

describe("sheet picker", () => {
  let account = "";
  const book = () =>
    workbook({
      Empty: [],
      Summary: [["Total", "1"]],
      Movements: [
        ["Date", "Description", "Amount"],
        ["2026-05-02", "SHEET TWO ROW", -3.5],
      ],
    });

  it("lists the non-empty sheets and reads the first one by default", async () => {
    account = await createAccount("Sheet Bank", "card");
    const body = await readBody<Upload>(await upload(await book(), "book.xlsx", account));
    expect(body).toMatchObject({ source: "xlsx", sheetName: "Summary", sheets: ["Summary", "Movements"] });
  });

  it("reads the chosen sheet, replacing the upload that was not imported, and imports it", async () => {
    const first = await readBody<Upload>(await upload(await book(), "book.xlsx", account));
    const chosen = await readBody<Upload>(
      await upload(await book(), "book.xlsx", account, { sheet: "Movements", replaceStatementId: first.statementId }),
    );
    expect(chosen).toMatchObject({ sheetName: "Movements", duplicate: false, header: ["Date", "Description", "Amount"] });
    expect(db().select().from(schema.statements).where(orm.eq(schema.statements.id, first.statementId)).get()).toBeUndefined();

    const response = await importRoute.POST(
      jsonRequest("POST", "/api/import", { statementId: chosen.statementId, prompt: "Parser", spec: chosen.guess.spec }),
    );
    expect(response.status).toBe(200);
    expect(descriptionsOf(chosen.statementId)).toEqual(["SHEET TWO ROW"]);
  });

  it("never discards an imported statement and rejects an unknown or oversized sheet name", async () => {
    const imported = db().select().from(schema.statements).where(orm.eq(schema.statements.status, "imported")).get()!;
    await upload(await book(), "book.xlsx", account, { sheet: "Summary", replaceStatementId: imported.id });
    expect(db().select().from(schema.statements).where(orm.eq(schema.statements.id, imported.id)).get()).toBeTruthy();

    const unknown = await upload(await book(), "book.xlsx", account, { sheet: "Nope" });
    expect(unknown.status).toBe(422);
    expect((await readBody<{ error: string }>(unknown)).error).toMatch(/no sheet named/);
    expect((await upload(await book(), "book.xlsx", account, { sheet: "x".repeat(201) })).status).toBe(422);
  });

  it("keeps the workbook limits when a sheet is chosen", async () => {
    const many: Record<string, string[][]> = {};
    for (let index = 0; index < 21; index += 1) many[`S${index}`] = [["a"]];
    const response = await upload(await workbook(many), "many.xlsx", account, { sheet: "S3" });
    expect(response.status).toBe(422);
    expect((await readBody<{ error: string }>(response)).error).toMatch(/sheets/);
  });
});

describe("encoding picker", () => {
  let account = "";

  it("auto-detects windows-1253 and reports it", async () => {
    account = await createAccount("Encoding Bank", "checking");
    const body = await readBody<Upload>(await upload(readBankFixture("greek-windows-1253"), "greek.csv", account));
    expect(body).toMatchObject({ source: "csv", encoding: "windows-1253" });
    expect(body.header).toContain("Ημερομηνία");
  });

  it("uses the chosen encoding on upload and import", async () => {
    const wrong = await readBody<Upload>(
      await upload(readBankFixture("greek-windows-1253"), "greek.csv", account, { encoding: "windows-1252" }),
    );
    expect(wrong.encoding).toBe("windows-1252");
    expect(wrong.header.join(";")).not.toMatch(/[Α-Ωα-ω]/);

    const greek = await readBody<Upload>(
      await upload(readBankFixture("greek-windows-1253"), "greek.csv", account, {
        encoding: "iso-8859-7",
        replaceStatementId: wrong.statementId,
      }),
    );
    expect(greek.encoding).toBe("iso-8859-7");
    expect(greek.header).toContain("Περιγραφή");
    const response = await importRoute.POST(
      jsonRequest("POST", "/api/import", { statementId: greek.statementId, prompt: "Parser", spec: greek.guess.spec }),
    );
    expect(response.status).toBe(200);
    expect(descriptionsOf(greek.statementId)).toContain("ΜΙΣΘΟΔΟΣΙΑ ΕΤΑΙΡΕΙΑ ΔΟΚΙΜΩΝ");

    const utf8 = await readBody<Upload>(
      await upload(readBankFixture("greek-windows-1253"), "greek.csv", account, { encoding: "utf-8" }),
    );
    expect(utf8.header.join(";")).toContain("�");
  });

  it("rejects an unsupported encoding", async () => {
    const response = await upload("a,b\n1,2\n", "x.csv", account, { encoding: "ebcdic" });
    expect(response.status).toBe(422);
  });
});
