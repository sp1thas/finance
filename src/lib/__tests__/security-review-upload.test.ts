import { existsSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import Papa from "papaparse";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { fileToCsv } from "../ingest/file-to-csv";
import { inspectXlsxArchive, XLSX_LIMITS } from "../ingest/limits";
import { parserSpecSchema } from "../parser/spec";
import { applyParserSpec } from "../parser/apply";
import { readParserFile } from "../parser/share";
import { jsonRequest, ORIGIN, readBody, useTempHome } from "./helpers";
import { num, sheetXml, str, xlsx } from "./security-xlsx-fixtures";

/**
 * Internal pre-review (#39), probes P8 to P12: hostile workbooks, formula injection in the export,
 * oversized uploads, path handling in uploads and restore, and prototype pollution through
 * parser specs and config backups. All data is synthetic.
 */
let home = "";
let db: typeof import("@/db");
let accounts: typeof import("@/app/api/accounts/route");
let statements: typeof import("@/app/api/statements/route");
let importRoute: typeof import("@/app/api/import/route");
let exportRoute: typeof import("@/app/api/export/route");
let configRoute: typeof import("@/app/api/backup/config/route");
let parserImport: typeof import("@/app/api/parsers/import/route");
let backup: typeof import("@/db/backup");
let backupConfig: typeof import("@/lib/server/backup-config");

beforeAll(async () => {
  home = useTempHome("security-upload");
  db = await import("@/db");
  accounts = await import("@/app/api/accounts/route");
  statements = await import("@/app/api/statements/route");
  importRoute = await import("@/app/api/import/route");
  exportRoute = await import("@/app/api/export/route");
  configRoute = await import("@/app/api/backup/config/route");
  parserImport = await import("@/app/api/parsers/import/route");
  backup = await import("@/db/backup");
  backupConfig = await import("@/lib/server/backup-config");
});

afterEach(() => vi.restoreAllMocks());

const SMALL = { ...XLSX_LIMITS, maxRows: 100, maxCells: 500 };

function rows(count: number, width = 1): string[] {
  return Array.from({ length: count }, (_, r) =>
    Array.from({ length: width }, (_, c) => num(`${String.fromCharCode(65 + c)}${r + 1}`, r)).join(""),
  );
}

function upload(bytes: Buffer | string, filename: string, accountId: string) {
  const form = new FormData();
  form.set("file", new File([typeof bytes === "string" ? bytes : new Uint8Array(bytes)], filename));
  form.set("accountId", accountId);
  return statements.POST(new Request(`${ORIGIN}/api/statements`, { method: "POST", body: form }));
}

function streamOf(totalBytes: number, chunk = 256 * 1024) {
  let sent = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= totalBytes) return controller.close();
      sent += chunk;
      controller.enqueue(new Uint8Array(chunk).fill(0x61));
    },
  });
}

let accountId = "";

describe("P8 malicious XLSX", () => {
  it("refuses a sheet over the row limit from the raw XML, before the workbook is loaded (fixed in this review)", async () => {
    expect(() => inspectXlsxArchive(xlsx({ sheets: [sheetXml(rows(101))] }), SMALL)).toThrow(/too large/);
    expect(() => inspectXlsxArchive(xlsx({ sheets: [sheetXml(rows(100))] }), SMALL)).not.toThrow();
    // the real limits, through the upload path: refused quickly, without loading 60,000 rows
    const started = Date.now();
    await expect(fileToCsv(xlsx({ sheets: [sheetXml(rows(60_000))] }), "big.xlsx")).rejects.toMatchObject({ status: 422 });
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("counts cells across every sheet, and namespace-prefixed rows too", () => {
    const wide = sheetXml(rows(50, 6)); // 300 cells
    expect(() => inspectXlsxArchive(xlsx({ sheets: [wide] }), SMALL)).not.toThrow();
    expect(() => inspectXlsxArchive(xlsx({ sheets: [wide, wide] }), SMALL)).toThrow(/too large/);
    const prefixed = `<?xml version="1.0"?><x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData>${Array.from(
      { length: 101 },
      (_, i) => `<x:row r="${i + 1}"><x:c r="A${i + 1}"><x:v>1</x:v></x:c></x:row>`,
    ).join("")}</x:sheetData></x:worksheet>`;
    expect(() => inspectXlsxArchive(xlsx({ sheets: [prefixed] }), SMALL)).toThrow(/too large/);
  });

  it("reads only cached values of formulas and external links, and never fetches anything", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const file = xlsx({
      sheets: [
        sheetXml([
          str("A1", "Date") + str("B1", "Description") + str("C1", "Amount"),
          str("A2", "2026-01-05") +
            `<c r="B2" t="str"><f>HYPERLINK("http://evil.example/leak","click")</f><v>click</v></c>` +
            `<c r="C2"><f>[1]Sheet1!A1</f><v>-12.5</v></c>`,
        ]),
      ],
      workbookRels: `<Relationship Id="rIdX" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLink" Target="externalLinks/externalLink1.xml"/>`,
      extra: [
        {
          name: "xl/externalLinks/externalLink1.xml",
          data: `<?xml version="1.0"?><externalLink xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><externalBook r:id="rId1"/></externalLink>`,
        },
        {
          name: "xl/externalLinks/_rels/externalLink1.xml.rels",
          data: `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLinkPath" Target="http://evil.example/book.xlsx" TargetMode="External"/></Relationships>`,
        },
      ],
    });
    const result = await fileToCsv(file, "links.xlsx");
    expect(result.csv.split("\n")[1]).toBe("2026-01-05,click,-12.5");
    expect(result.csv).not.toContain("evil.example");
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("does not resolve external XML entities (XXE)", async () => {
    const secretDir = mkdtempSync(join(tmpdir(), "pennyloom-xxe-"));
    const secret = join(secretDir, "secret.txt");
    writeFileSync(secret, "SYNTHETIC-XXE-MARKER");
    const prolog = `<!DOCTYPE worksheet [<!ENTITY xxe SYSTEM "file://${secret}">]>`;
    const file = xlsx({ sheets: [sheetXml([str("A1", "Date") + str("B1", "&xxe;")], prolog)] });
    // The XML parser refuses the undefined entity; the owner gets a 422, never the file's content.
    const failure = await fileToCsv(file, "xxe.xlsx").then(
      () => null,
      (error: unknown) => error as { status?: number; message: string },
    );
    expect(failure?.status).toBe(422);
    expect(failure?.message).not.toContain("SYNTHETIC-XXE-MARKER");
  });

  it("does not expand nested internal entities (billion laughs)", async () => {
    const levels = Array.from({ length: 10 }, (_, i) =>
      i === 0 ? `<!ENTITY l0 "lol">` : `<!ENTITY l${i} "${`&l${i - 1};`.repeat(10)}">`,
    ).join("");
    const file = xlsx({ sheets: [sheetXml([str("A1", "&l9;")], `<!DOCTYPE worksheet [${levels}]>`)] });
    const started = Date.now();
    await expect(fileToCsv(file, "lol.xlsx")).rejects.toMatchObject({ status: 422 });
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});

describe("P9 CSV injection in exports", () => {
  it("neutralises formula starters from bank text and file names in every text column", async () => {
    const created = await accounts.POST(
      jsonRequest("POST", "/api/accounts", { org: "=Org Bank", person: "+Synthetic Person", type: "checking" }),
    );
    accountId = (await readBody<{ account: { id: string } }>(created)).account.id;
    const csv = [
      "Date,Description,Amount",
      `2026-01-05,"=HYPERLINK(""http://evil.example"",""x"")",-10.00`,
      "2026-01-06,+SUM(1+1),-11.00",
      "2026-01-07,@cmd,-12.00",
      `2026-01-08,"-2+3 refund",13.00`,
      `2026-01-09,"\t=1+1",-14.00`,
      `2026-01-10,"\r=1+1",-15.00`,
      `2026-01-11,"=cmd|' /C calc'!A0",-16.00`,
    ].join("\n");
    const uploaded = await upload(csv, "=cmd.csv", accountId);
    expect(uploaded.status).toBe(200);
    const { statementId, guess } = await readBody<{ statementId: string; guess: { spec: Record<string, unknown> } }>(uploaded);
    const imported = await importRoute.POST(jsonRequest("POST", "/api/import", { statementId, prompt: "synthetic", spec: guess.spec }));
    expect(imported.status).toBe(200);

    const response = await exportRoute.GET(new Request(`${ORIGIN}/api/export`));
    const text = (await response.text()).replace(/^﻿/, "");
    const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
    expect(parsed.data.length).toBe(7);
    const numeric = new Set(["amount", "confidence", "statement_row"]);
    for (const row of parsed.data) {
      for (const [column, value] of Object.entries(row)) {
        if (numeric.has(column)) continue;
        expect(value, `${column}=${JSON.stringify(value)}`).not.toMatch(/^[=+\-@\t\r\n]/);
      }
      expect(row.statement_file).toBe("'=cmd.csv");
      expect(row.org).toBe("'=Org Bank");
    }
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="pennyloom-[\d-]+-\d+\.csv"$/);
  });
});

describe("P10 oversized uploads", () => {
  it("stops reading a statement upload past the cap even without Content-Length", async () => {
    const response = await statements.POST(
      new Request(`${ORIGIN}/api/statements`, {
        method: "POST",
        headers: { "content-type": "multipart/form-data; boundary=x" },
        body: streamOf(8_000_000),
        duplex: "half",
      } as RequestInit),
    );
    expect(response.status).toBe(413);
  });

  it("caps config restores and parser files the same way", async () => {
    const config = await configRoute.POST(
      new Request(`${ORIGIN}/api/backup/config`, { method: "POST", body: streamOf(21_000_000), duplex: "half" } as RequestInit),
    );
    expect(config.status).toBe(413);
    const parser = await parserImport.POST(
      new Request(`${ORIGIN}/api/parsers/import`, { method: "POST", body: streamOf(300_000), duplex: "half" } as RequestInit),
    );
    expect(parser.status).toBe(413);
  });

  it("refuses a parser file nested deeper than any parser needs", () => {
    let nested: unknown = "x";
    for (let i = 0; i < 2000; i += 1) nested = { a: nested };
    expect(() => readParserFile(JSON.stringify({ format: "pennyloom-parser", version: 1, deep: nested }))).toThrow(/nested too deeply/);
  });
});

describe("P11 path handling in uploads and restore", () => {
  it("uses an uploaded file name only as text, never as a path", async () => {
    const before = readdirSync(home).sort();
    const response = await upload("Date,Description,Amount\n2026-02-01,Synthetic,-1.00\n", "../../../../pennyloom-escape.csv", accountId);
    expect(response.status).toBe(200);
    expect(readdirSync(home).sort()).toEqual(before);
    expect(existsSync(resolve(home, "../../../../pennyloom-escape.csv"))).toBe(false);
    expect(existsSync(resolve(home, "../pennyloom-escape.csv"))).toBe(false);
  });

  it("lists only snapshot files with the expected name and shows no paths", () => {
    const dir = join(home, "backups");
    backup.createSnapshot(db.getDb().$client, home, "manual");
    writeFileSync(join(dir, "evil.sqlite"), "x");
    writeFileSync(join(dir, "pennyloom-2026-01-01T00-00-00-000Z-manual.sqlite.partial"), "x");
    const names = backup.listSnapshots(home).map((snapshot) => snapshot.name);
    expect(names.every((name) => /^pennyloom-[\dTZ-]+-(\d+-)?manual\.sqlite$/.test(name))).toBe(true);
  });

  it("refuses to restore a backup carrying a trigger or a view (fixed in this review)", () => {
    const dir = mkdtempSync(join(tmpdir(), "pennyloom-restore-"));
    const file = join(dir, "crafted.sqlite");
    db.getDb().$client.prepare("VACUUM INTO ?").run(file);
    const crafted = new Database(file);
    crafted.exec(
      "CREATE TRIGGER sneaky AFTER INSERT ON transactions BEGIN UPDATE transactions SET amount = 0 WHERE id = NEW.id; END;",
    );
    crafted.close();
    expect(() => backup.restoreSnapshot(file, mkdtempSync(join(tmpdir(), "pennyloom-target-")))).toThrow(/trigger sneaky/);

    const viewFile = join(dir, "view.sqlite");
    db.getDb().$client.prepare("VACUUM INTO ?").run(viewFile);
    const withView = new Database(viewFile);
    withView.exec("CREATE VIEW leak AS SELECT * FROM settings");
    withView.close();
    expect(() => backup.inspectBackup(viewFile)).toThrow(/view leak/);

    // an ordinary snapshot still restores
    const clean = join(dir, "clean.sqlite");
    db.getDb().$client.prepare("VACUUM INTO ?").run(clean);
    expect(backup.restoreSnapshot(clean, mkdtempSync(join(tmpdir(), "pennyloom-target-"))).userVersion).toBeGreaterThan(0);
  });
});

describe("P12 prototype pollution through parser spec JSON and config backups", () => {
  const spec = {
    delimiter: ",",
    columns: { date: "Date", description: "Description", amount: "Amount" },
    dateFormat: "YYYY-MM-DD",
  };

  it("drops __proto__ and constructor keys from a spec and leaves Object.prototype alone", () => {
    const text = JSON.stringify(spec).replace(
      '{"delimiter"',
      '{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted":"yes"}},"delimiter"',
    ).replace('"columns":{', '"columns":{"__proto__":{"polluted":"yes"},');
    const parsed = parserSpecSchema.parse(JSON.parse(text));
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype);
    expect(Object.keys(parsed)).not.toContain("__proto__");
    expect(Object.keys(parsed.columns)).not.toContain("__proto__");
    expect((parsed as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("does not resolve template placeholders through the prototype chain", () => {
    const parsed = parserSpecSchema.parse({ ...spec, descriptionTemplate: "{__proto__}|{constructor}|{toString}|{Description}" });
    const result = applyParserSpec("Date,Description,Amount\n2026-01-01,Synthetic shop,-1.00\n", parsed);
    const description = result.transactions[0]?.description ?? "";
    expect(description).toContain("Synthetic shop");
    expect(description).not.toMatch(/function|\[object|native code/);
  });

  it("reads a parser file with pollution keys without polluting anything", () => {
    const file = `{"format":"pennyloom-parser","version":1,"prompt":"synthetic","__proto__":{"polluted":"yes"},"spec":${JSON.stringify({ ...spec, constructor: { prototype: { polluted: "yes" } } })}}`;
    const parsed = readParserFile(file);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(parsed)).toEqual(expect.not.arrayContaining(["__proto__"]));
  });

  it("restores a config backup with pollution and SQL-looking keys as plain data", () => {
    const input = JSON.parse(
      JSON.stringify({
        format: "pennyloom-config",
        version: 1,
        schemaVersion: 1,
        exportedAt: "2026-01-01T00:00:00.000Z",
        tables: {
          accounts: [],
          categories: [],
          parsers: [],
          rules: [],
          person_context: [],
          household_context: [{ id: "h-synthetic", PLACEHOLDER: "x", 'id" ) ; DROP TABLE accounts; --': "x" }],
          budgets: [],
        },
      }).replace('"PLACEHOLDER"', '"__proto__"'),
    );
    expect(() => backupConfig.restoreConfig(db.getDb().$client, input)).not.toThrow();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    const tables = db.getDb().$client.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'accounts'").all();
    expect(tables).toHaveLength(1);
  });
});
