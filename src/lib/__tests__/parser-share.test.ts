import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { readBankFixture } from "@/lib/fixtures/statements";
import { jsonRequest, ORIGIN, readBody, routeParams, useTempHome } from "./helpers";

/**
 * Parser files: export scrubs private data, import validates and rejects bad
 * files, and an exported parser reads the same statement on a clean database.
 * Everything here is synthetic.
 */
let accountsRoute: typeof import("@/app/api/accounts/route");
let statementsRoute: typeof import("@/app/api/statements/route");
let importRoute: typeof import("@/app/api/import/route");
let exportParserRoute: typeof import("@/app/api/parsers/[id]/export/route");
let importParserRoute: typeof import("@/app/api/parsers/import/route");
let share: typeof import("@/lib/parser/share");
let dbModule: typeof import("@/db");
let schema: typeof import("@/db/schema");
let orm: typeof import("drizzle-orm");
let ingest: typeof import("@/lib/ingest/file-to-csv");
let apply: typeof import("@/lib/parser/apply");

beforeAll(async () => {
  useTempHome("parser-share");
  accountsRoute = await import("@/app/api/accounts/route");
  statementsRoute = await import("@/app/api/statements/route");
  importRoute = await import("@/app/api/import/route");
  exportParserRoute = await import("@/app/api/parsers/[id]/export/route");
  importParserRoute = await import("@/app/api/parsers/import/route");
  share = await import("@/lib/parser/share");
  dbModule = await import("@/db");
  schema = await import("@/db/schema");
  orm = await import("drizzle-orm");
  ingest = await import("@/lib/ingest/file-to-csv");
  apply = await import("@/lib/parser/apply");
});

type Upload = {
  statementId: string;
  guess: { spec: Record<string, unknown> };
  approvedParser: { id: string; version: number; prompt: string; spec: Record<string, unknown>; imported?: boolean } | null;
};

/** Closes the database and points the app at a new, empty data folder. */
function freshDatabase(prefix: string) {
  const cache = globalThis as typeof globalThis & { __pennyloomDb?: { $client: { close(): void } } };
  cache.__pennyloomDb?.$client.close();
  delete cache.__pennyloomDb;
  useTempHome(prefix);
}

async function createAccount(person: string, org = "Example Bank"): Promise<string> {
  const response = await accountsRoute.POST(jsonRequest("POST", "/api/accounts", { org, person, type: "checking" }));
  return (await readBody<{ account: { id: string } }>(response)).account.id;
}

async function upload(bytes: Buffer | string, filename: string, accountId: string): Promise<Upload> {
  const form = new FormData();
  form.set("file", new File([typeof bytes === "string" ? bytes : new Uint8Array(bytes)], filename));
  form.set("accountId", accountId);
  const response = await statementsRoute.POST(new Request(`${ORIGIN}/api/statements`, { method: "POST", body: form }));
  expect(response.status).toBe(200);
  return readBody<Upload>(response);
}

async function importWith(statementId: string, prompt: string, spec: unknown) {
  const response = await importRoute.POST(jsonRequest("POST", "/api/import", { statementId, prompt, spec }));
  expect(response.status).toBe(200);
  return readBody<{ parserId: string; report: { added: number } }>(response);
}

async function exportText(parserId: string) {
  const response = await exportParserRoute.GET(
    jsonRequest("GET", `/api/parsers/${parserId}/export`),
    routeParams({ id: parserId }),
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="pennyloom-parser-[a-z0-9-]+-v\d+\.json"$/);
  return response.text();
}

function importFile(accountId: string, content: string) {
  return importParserRoute.POST(jsonRequest("POST", "/api/parsers/import", { accountId, content }));
}

function parserCount(): number {
  return dbModule.getDb().select().from(schema.parsers).all().length;
}

const PREAMBLE_CSV = [
  "Statement for;Jordan Example;Account 123456789012",
  "Date;Text;Amount;Holder",
  "2026-03-02;CARD PAYMENT LANTERN BAKERY;-4,20;JORDAN EXAMPLE",
  "2026-03-05;SALARY MAPLE WORKS;1500,00;JORDAN EXAMPLE",
  "2026-03-09;CARD PAYMENT RIVERSIDE BOOKS;-18,90;JORDAN EXAMPLE",
].join("\n");

const PREAMBLE_SPEC = {
  delimiter: ";",
  headerRow: 1,
  dataStartRow: 2,
  columns: { date: "Date", description: "Text", amount: "Amount" },
  dateFormat: "YYYY-MM-DD",
  decimalFormat: "comma",
};

describe("parser export", () => {
  it("writes no sample header and no value from the account's statements", async () => {
    const accountId = await createAccount("Jordan Example");
    const uploaded = await upload(PREAMBLE_CSV, "march.csv", accountId);
    const leakyPrompt =
      "Statement of Jordan Example (Account 123456789012, IBAN GR16 0110 1250 0000 0001 2300 695). " +
      'Header on row 2: "Date", "Text", "Amount", and a "Holder" column to ignore. ' +
      "Rows look like CARD PAYMENT LANTERN BAKERY with -4,20, or SALARY MAPLE WORKS.";
    const { parserId } = await importWith(uploaded.statementId, leakyPrompt, PREAMBLE_SPEC);

    const parser = dbModule.getDb().select().from(schema.parsers).where(orm.eq(schema.parsers.id, parserId)).get();
    expect(JSON.parse(parser!.sampleHeader)).toEqual(["Date", "Text", "Amount", "Holder"]);

    const text = await exportText(parserId);
    const file = JSON.parse(text) as Record<string, unknown>;
    expect(Object.keys(file).sort()).toEqual(["format", "name", "prompt", "spec", "version"]);
    expect(text).not.toContain("sampleHeader");
    expect(text).not.toContain("headerSignature");
    expect(text).not.toContain(parser!.sampleHeader);
    expect(text).not.toContain(parserId);
    expect(text).not.toContain(accountId);
    expect(text).not.toContain("Holder");
    for (const secret of [
      "Jordan",
      "JORDAN",
      "123456789012",
      "GR16",
      "LANTERN BAKERY",
      "SALARY MAPLE WORKS",
      "RIVERSIDE",
      "-4,20",
      "1500,00",
      "2026-03-02",
    ]) {
      expect(text).not.toContain(secret);
    }
    // Every cell of the statement other than the header is absent.
    const cells = PREAMBLE_CSV.split("\n")
      .filter((_, index) => index !== 1)
      .flatMap((line) => line.split(";"))
      .filter((cell) => cell.length >= 4);
    for (const cell of cells) expect(text).not.toContain(cell);

    // What the parser needs is still there.
    expect(file.spec).toMatchObject({ columns: { date: "Date", description: "Text", amount: "Amount" }, headerRow: 1 });
    expect(file.prompt).toContain('"Date", "Text", "Amount"');
    expect(file.prompt).toContain(share.REDACTED);
  });

  it("answers 404 for an unknown parser and 422 for one whose spec is broken", async () => {
    const missing = await exportParserRoute.GET(jsonRequest("GET", "/api/parsers/nope/export"), routeParams({ id: "nope" }));
    expect(missing.status).toBe(404);

    const parser = dbModule.getDb().select().from(schema.parsers).get()!;
    dbModule.getDb().update(schema.parsers).set({ spec: "{}" }).where(orm.eq(schema.parsers.id, parser.id)).run();
    const broken = await exportParserRoute.GET(
      jsonRequest("GET", `/api/parsers/${parser.id}/export`),
      routeParams({ id: parser.id }),
    );
    expect(broken.status).toBe(422);
  });

  it("names the download safely", () => {
    expect(share.parserFileName("Τράπεζα Παράδειγμα", 2)).toBe("pennyloom-parser-bank-v2.json");
    expect(share.parserFileName('Example "Bank" / CSV', 1)).toBe("pennyloom-parser-example-bank-csv-v1.json");
  });
});

describe("export then import on a clean database", () => {
  it("reproduces the parser and reads the same statement", async () => {
    freshDatabase("parser-share-source");
    const sourceAccount = await createAccount("Tester", "Τράπεζα Παράδειγμα");
    const bytes = readBankFixture("greek-windows-1253");
    const first = await upload(bytes, "greek.csv", sourceAccount);
    const prompt = "Semicolon CSV with Greek headers; dates DD/MM/YYYY; amounts like 1.234,56.";
    const imported = await importWith(first.statementId, prompt, first.guess.spec);
    const sourceRows = dbModule
      .getDb()
      .select({ postedAt: schema.transactions.postedAt, amountCents: schema.transactions.amountCents, description: schema.transactions.description })
      .from(schema.transactions)
      .all();
    const text = await exportText(imported.parserId);
    const exported = JSON.parse(text) as { prompt: string; spec: unknown };

    freshDatabase("parser-share-clean");
    expect(parserCount()).toBe(0);
    const accountId = await createAccount("Someone Else", "Another Bank");
    const response = await importFile(accountId, text);
    expect(response.status).toBe(200);
    const { parser } = await readBody<{ parser: { id: string; version: number; status: string } }>(response);
    expect(parser).toMatchObject({ version: 1, status: "draft" });
    const stored = dbModule.getDb().select().from(schema.parsers).where(orm.eq(schema.parsers.id, parser.id)).get()!;
    expect(stored).toMatchObject({ headerSignature: "", sampleHeader: "[]", prompt: exported.prompt });
    expect(JSON.parse(stored.spec)).toEqual(exported.spec);

    // The wizard offers the imported parser for a file it reads cleanly.
    const second = await upload(bytes, "greek.csv", accountId);
    expect(second.approvedParser).toMatchObject({ id: parser.id, imported: true, prompt: exported.prompt });
    expect(second.approvedParser!.spec).toEqual(exported.spec);

    // Importing with it approves a version with the real header signature and yields the same rows.
    const result = await importWith(second.statementId, second.approvedParser!.prompt, second.approvedParser!.spec);
    expect(result.report.added).toBe(sourceRows.length);
    const rows = dbModule
      .getDb()
      .select({ postedAt: schema.transactions.postedAt, amountCents: schema.transactions.amountCents, description: schema.transactions.description })
      .from(schema.transactions)
      .all();
    const key = (row: { postedAt: string; amountCents: number; description: string }) =>
      `${row.postedAt}|${row.amountCents}|${row.description}`;
    expect(rows.map(key).sort()).toEqual(sourceRows.map(key).sort());
    const approved = dbModule.getDb().select().from(schema.parsers).where(orm.eq(schema.parsers.status, "approved")).get();
    expect(approved?.headerSignature).not.toBe("");
  });

  it("does not offer an imported parser that cannot read the file", async () => {
    const accountId = await createAccount("Other Person", "Third Bank");
    await importFile(accountId, readFileSync(join(process.cwd(), "parsers", "example-debit-credit-semicolon.json"), "utf8"));
    const uploaded = await upload("When,What,How much\n2026-01-02,SHOP,-1.00\n", "other.csv", accountId);
    expect(uploaded.approvedParser).toBeNull();
  });
});

describe("parser import rejects invalid files", () => {
  let accountId: string;
  const valid = () =>
    JSON.parse(readFileSync(join(process.cwd(), "parsers", "example-greek-windows-1253.json"), "utf8")) as Record<
      string,
      unknown
    >;

  beforeAll(async () => {
    accountId = await createAccount("Reject Tester", "Reject Bank");
  });

  const cases: [string, () => string, number, RegExp][] = [
    ["not JSON", () => "date;amount\n", 422, /Not a JSON file/],
    ["a JSON array", () => "[]", 422, /Not a Pennyloom parser file/],
    ["the wrong format", () => JSON.stringify({ ...valid(), format: "something-else" }), 422, /expected "format"/],
    ["the wrong version", () => JSON.stringify({ ...valid(), version: 2 }), 422, /Unsupported parser file version/],
    [
      "an invalid spec",
      () => JSON.stringify({ ...valid(), spec: { delimiter: ";", columns: { date: "D" }, dateFormat: "DD/MM/YYYY" } }),
      422,
      /Invalid parser file.*spec/,
    ],
    ["a missing prompt", () => JSON.stringify({ ...valid(), prompt: "  " }), 422, /Invalid parser file.*prompt/],
    [
      "an unsafe pattern",
      () => JSON.stringify({ ...valid(), spec: { ...(valid().spec as object), descriptionPattern: "(a+)+$" } }),
      422,
      /Unsafe pattern.*descriptionPattern/,
    ],
    [
      "deep nesting",
      () => JSON.stringify({ ...valid(), extra: JSON.parse(`${"[".repeat(40)}${"]".repeat(40)}`) }),
      422,
      /nested too deeply/,
    ],
    ["more than 64 KB", () => JSON.stringify({ ...valid(), name: "x".repeat(70_000) }), 413, /64 KB/],
  ];

  it.each(cases)("rejects %s without storing anything", async (_label, content, status, message) => {
    const before = parserCount();
    const response = await importFile(accountId, content());
    expect(response.status).toBe(status);
    expect((await readBody<{ error: string }>(response)).error).toMatch(message);
    expect(parserCount()).toBe(before);
  });

  it("rejects an oversized body, a non-JSON body, a missing account and an unknown one", async () => {
    const huge = await importParserRoute.POST(
      jsonRequest("POST", "/api/parsers/import", { accountId, content: "x".repeat(200_000) }),
    );
    expect(huge.status).toBe(413);
    const notJson = await importParserRoute.POST(jsonRequest("POST", "/api/parsers/import", "{oops"));
    expect(notJson.status).toBe(400);
    expect((await importFile("", JSON.stringify(valid()))).status).toBe(422);
    expect((await importFile("missing", JSON.stringify(valid()))).status).toBe(404);
  });

  it("ignores unknown keys such as a sample header", async () => {
    const response = await importFile(accountId, JSON.stringify({ ...valid(), sampleHeader: ["Private"], notes: "x" }));
    expect(response.status).toBe(200);
    const { parser } = await readBody<{ parser: { id: string } }>(response);
    const stored = dbModule.getDb().select().from(schema.parsers).where(orm.eq(schema.parsers.id, parser.id)).get()!;
    expect(stored.sampleHeader).toBe("[]");
    expect(stored.notes).toBe("Imported from a parser file: Example Greek bank, semicolon CSV (synthetic)");
  });
});

describe("the parsers folder", () => {
  const fixtureFor: Record<string, string> = {
    "example-greek-windows-1253.json": "greek-windows-1253",
    "example-debit-credit-semicolon.json": "savings-2026-01",
  };

  it("holds only valid parser files, each reading its synthetic fixture", async () => {
    const files = readdirSync(join(process.cwd(), "parsers")).filter((name) => name.endsWith(".json"));
    expect(files.sort()).toEqual(Object.keys(fixtureFor).sort());
    for (const name of files) {
      const file = share.readParserFile(readFileSync(join(process.cwd(), "parsers", name), "utf8"));
      const { csv } = await ingest.fileToCsv(readBankFixture(fixtureFor[name]), `${name}.csv`, {});
      const parsed = apply.applyParserSpec(csv, file.spec);
      expect(apply.hasBlockingAnomalies(parsed)).toBe(false);
      expect(parsed.transactions.length).toBeGreaterThan(0);
    }
  });
});
