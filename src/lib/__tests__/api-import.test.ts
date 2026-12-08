import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import Papa from "papaparse";
import { getBankFixture, readBankFixture } from "@/lib/fixtures/statements";
import { jsonRequest, mockOpenRouter, ORIGIN, readBody, routeParams, useTempHome } from "./helpers";

/** Upload → parser → import → export, through the route handlers, on the synthetic fixtures. */
let accounts: typeof import("@/app/api/accounts/route");
let statements: typeof import("@/app/api/statements/route");
let preview: typeof import("@/app/api/parsers/preview/route");
let generate: typeof import("@/app/api/parsers/generate/route");
let parserById: typeof import("@/app/api/parsers/[id]/route");
let importRoute: typeof import("@/app/api/import/route");
let exportRoute: typeof import("@/app/api/export/route");
let exporter: typeof import("@/lib/server/export");

beforeAll(async () => {
  useTempHome("api-import");
  accounts = await import("@/app/api/accounts/route");
  statements = await import("@/app/api/statements/route");
  preview = await import("@/app/api/parsers/preview/route");
  generate = await import("@/app/api/parsers/generate/route");
  parserById = await import("@/app/api/parsers/[id]/route");
  importRoute = await import("@/app/api/import/route");
  exportRoute = await import("@/app/api/export/route");
  exporter = await import("@/lib/server/export");
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.OPENROUTER_API_KEY;
});

type Upload = {
  statementId: string;
  duplicate: boolean;
  alreadyImported: boolean;
  source?: string;
  guess: { spec: Record<string, unknown> };
  approvedParser: { id: string; spec: Record<string, unknown> } | null;
};

function upload(bytes: Buffer | string, filename: string, accountId: string) {
  const form = new FormData();
  form.set("file", new File([typeof bytes === "string" ? bytes : new Uint8Array(bytes)], filename));
  form.set("accountId", accountId);
  return statements.POST(new Request(`${ORIGIN}/api/statements`, { method: "POST", body: form }));
}

async function createAccount(body: Record<string, unknown>) {
  const response = await accounts.POST(jsonRequest("POST", "/api/accounts", body));
  return { response, body: await readBody<{ account: { id: string; currency: string }; created: boolean }>(response) };
}

let checkingId = "";
let first: Upload;

describe("accounts", () => {
  it("creates an account once, with a slug id and upper-case currency", async () => {
    const created = await createAccount({ org: "Example Bank", person: "Demo Person", type: "checking", currency: "eur" });
    expect(created.response.status).toBe(201);
    expect(created.body.account).toMatchObject({ id: "example-bank-checking-demo-person", currency: "EUR" });
    checkingId = created.body.account.id;
    const again = await createAccount({ org: "Example Bank", person: "Demo Person", type: "checking" });
    expect(again.response.status).toBe(200);
    expect(again.body.created).toBe(false);
  });

  it("validates input", async () => {
    expect((await createAccount({ org: "", person: "x", type: "y" })).response.status).toBe(422);
    expect((await createAccount({ org: "a", person: "b", type: "c", currency: "EURO" })).response.status).toBe(422);
    expect((await accounts.POST(jsonRequest("POST", "/api/accounts", "not json"))).status).toBe(422);
  });
});

describe("statement upload", () => {
  it("stores a CSV and returns the guessed spec", async () => {
    const response = await upload(readBankFixture("checking-2026-01"), "jan.csv", checkingId);
    expect(response.status).toBe(200);
    first = await readBody<Upload>(response);
    expect(first).toMatchObject({ duplicate: false, alreadyImported: false, source: "csv", approvedParser: null });
    expect(first.guess.spec).toMatchObject({ delimiter: ",", columns: { date: "Date", amount: "Amount" } });
  });

  it("recognises the same file again as a duplicate", async () => {
    const body = await readBody<Upload>(await upload(readBankFixture("checking-2026-01"), "copy.csv", checkingId));
    expect(body).toMatchObject({ duplicate: true, statementId: first.statementId, alreadyImported: false });
  });

  it("refuses bad uploads with readable errors", async () => {
    const missingFile = new FormData();
    missingFile.set("accountId", checkingId);
    expect((await statements.POST(new Request(`${ORIGIN}/api/statements`, { method: "POST", body: missingFile }))).status).toBe(400);
    expect((await upload("a,b", "a.csv", "")).status).toBe(400);
    expect((await upload("a,b", "a.csv", "nope")).status).toBe(404);
    expect((await upload("   \n", "empty.csv", checkingId)).status).toBe(400);
    const xls = await upload(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]), "old.xls", checkingId);
    expect(xls.status).toBe(400);
    expect((await readBody(xls)).error).toMatch(/Legacy \.xls/);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const corrupt = await upload(Buffer.from("PK\u0003\u0004 definitely not a zip"), "broken.xlsx", checkingId);
    expect([400, 413, 415, 422]).toContain(corrupt.status);
    vi.restoreAllMocks();
  });

  it("converts an XLSX upload to CSV", async () => {
    const card = await createAccount({ ...getBankFixture("card-2026-01").account });
    const body = await readBody<Upload>(await upload(readBankFixture("card-2026-01"), "card.xlsx", card.body.account.id));
    expect(body.source).toBe("xlsx");
    expect(body.guess.spec).toMatchObject({ columns: { debit: "Debit", credit: "Credit" } });
  });
});

describe("parsers and import", () => {
  it("previews a spec against the stored file", async () => {
    const response = await preview.POST(jsonRequest("POST", "/api/parsers/preview", { statementId: first.statementId, spec: first.guess.spec }));
    const body = await readBody<{ transactions: unknown[]; anomalies: unknown[] }>(response);
    expect(body.transactions).toHaveLength(9);
    expect(body.anomalies).toEqual([]);
    expect((await preview.POST(jsonRequest("POST", "/api/parsers/preview", { statementId: "missing", spec: first.guess.spec }))).status).toBe(404);
    expect((await preview.POST(jsonRequest("POST", "/api/parsers/preview", { statementId: first.statementId, spec: { delimiter: "," } }))).status).toBe(422);
  });

  it("generates a draft parser with a mocked model", async () => {
    process.env.OPENROUTER_API_KEY = "test-key";
    mockOpenRouter(() => ({ prompt: "Comma separated with ISO dates and a signed amount.", spec: first.guess.spec }));
    const response = await generate.POST(jsonRequest("POST", "/api/parsers/generate", { statementId: first.statementId, notes: "synthetic" }));
    expect(response.status).toBe(200);
    const body = await readBody<{ parserId: string; version: number; preview: { transactions: unknown[] } }>(response);
    expect(body.version).toBe(1);
    expect(body.preview.transactions).toHaveLength(9);

    const patched = await parserById.PATCH(jsonRequest("PATCH", `/api/parsers/${body.parserId}`, { status: "archived", prompt: "Edited prompt" }), routeParams({ id: body.parserId }));
    expect((await readBody<{ parser: { status: string; prompt: string } }>(patched)).parser).toMatchObject({ status: "archived", prompt: "Edited prompt" });
    expect((await parserById.PATCH(jsonRequest("PATCH", "/api/parsers/x", {}), routeParams({ id: "x" }))).status).toBe(404);
  });

  it("reports a missing key or a missing statement when generating", async () => {
    mockOpenRouter(() => ({}));
    expect((await generate.POST(jsonRequest("POST", "/api/parsers/generate", { statementId: first.statementId }))).status).toBe(412);
    expect((await generate.POST(jsonRequest("POST", "/api/parsers/generate", { statementId: "missing" }))).status).toBe(404);
  });

  it("refuses a spec the file contradicts", async () => {
    const broken = { ...first.guess.spec, columns: { date: "Nope", amount: "Amount", description: "Description" } };
    const response = await importRoute.POST(jsonRequest("POST", "/api/import", { statementId: first.statementId, prompt: "p", spec: broken }));
    expect(response.status).toBe(422);
    expect((await readBody<{ anomalies: { kind: string }[] }>(response)).anomalies[0].kind).toBe("missing-column");
  });

  it("imports, approves the parser and refuses a second import", async () => {
    const response = await importRoute.POST(jsonRequest("POST", "/api/import", { statementId: first.statementId, prompt: "Signed amount.", spec: first.guess.spec }));
    expect(response.status).toBe(200);
    const body = await readBody<{ report: { added: number; exactDuplicates: number }; version: number; parserId: string }>(response);
    expect(body.report).toMatchObject({ added: 8, exactDuplicates: 1 });
    expect(body.version).toBe(2);
    const again = await importRoute.POST(jsonRequest("POST", "/api/import", { statementId: first.statementId, prompt: "Signed amount.", spec: first.guess.spec }));
    expect(again.status).toBe(409);
    expect((await importRoute.POST(jsonRequest("POST", "/api/import", { statementId: "missing", prompt: "p", spec: first.guess.spec }))).status).toBe(404);

    // The next statement of the same shape is offered the approved parser, and reusing it keeps the version.
    const next = await readBody<Upload>(await upload(readBankFixture("checking-2026-02"), "feb.csv", checkingId));
    expect(next.approvedParser?.id).toBe(body.parserId);
    const reused = await importRoute.POST(jsonRequest("POST", "/api/import", { statementId: next.statementId, prompt: "Signed amount.", spec: next.approvedParser!.spec }));
    const reusedBody = await readBody<{ version: number; report: { suspects: unknown[]; exactDuplicates: number } }>(reused);
    expect(reusedBody.version).toBe(2);
    expect(reusedBody.report).toMatchObject({ exactDuplicates: 2 });
    expect(reusedBody.report.suspects).toHaveLength(1);

    const dup = await readBody<Upload>(await upload(readBankFixture("checking-2026-01"), "jan.csv", checkingId));
    expect(dup).toMatchObject({ duplicate: true, alreadyImported: true });
  });
});

describe("export", () => {
  it("downloads the ledger as BOM-prefixed CSV with the stable column list", async () => {
    const response = await exportRoute.GET(new Request(`${ORIGIN}/api/export?status=all`));
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="pennyloom-\d{4}-\d{2}-\d{2}-11\.csv"$/);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const bytes = Buffer.from(await response.arrayBuffer());
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // so Excel reads Greek text as UTF-8
    const parsed = Papa.parse<Record<string, string>>(bytes.subarray(3).toString("utf8"), { header: true, skipEmptyLines: true });
    expect(parsed.meta.fields).toEqual([...exporter.EXPORT_COLUMNS]);
    expect(parsed.data).toHaveLength(11);
    const payroll = parsed.data.find((row) => row.description_raw === "ACME PAYROLL JANUARY")!;
    expect(payroll).toMatchObject({ amount: "1500.00", direction: "in", org: "Example Bank", statement_file: "jan.csv", statement_row: "4" });
    expect(parsed.data.find((row) => row.description_raw === "CARD PAYMENT SAMPLE CAFE")).toMatchObject({ amount: "-4.50", direction: "out" });
  });

  it("filters by account, status, date range and text", () => {
    expect(exporter.buildExport({ accountId: "nobody" }).count).toBe(0);
    expect(exporter.buildExport({ status: "approved" }).count).toBe(0);
    expect(exporter.buildExport({ status: "uncategorized" }).count).toBe(11);
    expect(exporter.buildExport({ from: "2026-02-01" }).count).toBe(2);
    expect(exporter.buildExport({ to: "2026-01-05" }).count).toBe(3);
    expect(exporter.buildExport({ q: "payroll" }).count).toBe(2);
    const limited = exporter.buildExport({}, 3);
    expect(limited.count).toBe(11);
    expect(limited.csv.trim().split("\n")).toHaveLength(4);
    expect(limited.preview.length).toBe(3);
  });
});
