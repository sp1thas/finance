/**
 * Times real imports against a running Pennyloom server (native `npm start` or the Docker image):
 * every synthetic fixture in `fixtures/statements/`, then one larger generated statement, each
 * through the same HTTP path the UI uses (upload -> heuristic spec -> import).
 *
 *   npx tsx scripts/import-benchmark.ts --setup-code XXXX-... [--url http://127.0.0.1:3000] [--rows 5000] [--label native]
 *
 * Needs a fresh server (no password set yet): it completes first-run setup with a random password
 * and the one-time setup code the server printed to its log (`--setup-code`, or
 * `PENNYLOOM_SETUP_CODE`; `scripts/setup-code-from-log.sh` reads it from a log).
 * All data is synthetic. Writes a Markdown table to stdout and to $GITHUB_STEP_SUMMARY when set.
 */
import { appendFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { BANK_FIXTURES, readBankFixture, type BankFixtureAccount } from "../src/lib/fixtures/statements";

type Options = { url: string; rows: number; label: string; setupCode: string };

function parseArgs(argv: string[]): Options {
  const options: Options = {
    url: "http://127.0.0.1:3000",
    rows: 5000,
    label: process.arch,
    setupCode: process.env.PENNYLOOM_SETUP_CODE ?? "",
  };
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (flag === "--url") options.url = value.replace(/\/$/, "");
    else if (flag === "--rows") options.rows = Number(value);
    else if (flag === "--label") options.label = value;
    else if (flag === "--setup-code") options.setupCode = value;
    else throw new Error(`Unknown argument ${flag}`);
  }
  if (!Number.isInteger(options.rows) || options.rows < 1) throw new Error("--rows must be a positive integer");
  if (!options.setupCode) throw new Error("--setup-code is required: copy it from the server log");
  return options;
}

type Result = { name: string; rows: number; added: number; duplicates: number; suspects: number; uploadMs: number; importMs: number };

class Client {
  private cookie = "";
  constructor(private readonly base: string) {}

  private headers(extra: Record<string, string> = {}) {
    return { origin: this.base, ...(this.cookie ? { cookie: this.cookie } : {}), ...extra };
  }

  async json<T>(path: string, body: unknown): Promise<T> {
    const response = await fetch(this.base + path, {
      method: "POST",
      headers: this.headers({ "content-type": "application/json" }),
      body: JSON.stringify(body),
    });
    return this.read<T>(path, response);
  }

  async upload<T>(path: string, form: FormData): Promise<T> {
    const response = await fetch(this.base + path, { method: "POST", headers: this.headers(), body: form });
    return this.read<T>(path, response);
  }

  private async read<T>(path: string, response: Response): Promise<T> {
    const setCookie = response.headers.get("set-cookie");
    if (setCookie) this.cookie = setCookie.split(";")[0];
    const text = await response.text();
    if (!response.ok) throw new Error(`${path} answered ${response.status}: ${text.slice(0, 300)}`);
    return JSON.parse(text) as T;
  }
}

async function waitForHealth(base: string) {
  for (let attempt = 0; attempt < 90; attempt += 1) {
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`${base}/api/health did not answer in time`);
}

/** A year of plausible checking-account rows with unique references, deterministic for a given size. */
function syntheticStatement(rows: number): string {
  const merchants = ["CORNER GROCER", "SAMPLE CAFE", "CITY TRANSIT", "EXAMPLE PHARMACY", "DEMO FUEL", "BOOKSHOP TEST", "UTILITY CO", "STREAMING DEMO"];
  let seed = 42;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const start = Date.UTC(2026, 0, 1);
  const lines = ["Date,Description,Amount,Balance"];
  let balance = 2000_00;
  for (let i = 0; i < rows; i += 1) {
    const date = new Date(start + Math.floor((i / rows) * 365) * 86_400_000).toISOString().slice(0, 10);
    const income = i % 40 === 0;
    const cents = income ? 1500_00 : -Math.round(100 + next() * 12_000);
    balance += cents;
    const description = income ? `ACME PAYROLL REF ${i}` : `CARD PAYMENT ${merchants[i % merchants.length]} REF ${i}`;
    lines.push(`${date},${description},${(cents / 100).toFixed(2)},${(balance / 100).toFixed(2)}`);
  }
  return lines.join("\n") + "\n";
}

type Upload = { statementId: string; guess: { spec: unknown } };
type Imported = { report: { total: number; added: number; exactDuplicates: number; suspects: unknown[] } };

async function importFile(client: Client, accountId: string, name: string, bytes: Uint8Array, filename: string): Promise<Result> {
  const form = new FormData();
  form.set("accountId", accountId);
  form.set("file", new Blob([new Uint8Array(bytes)]), filename);
  const t0 = performance.now();
  const uploaded = await client.upload<Upload>("/api/statements", form);
  const t1 = performance.now();
  const imported = await client.json<Imported>("/api/import", {
    statementId: uploaded.statementId,
    prompt: "Benchmark import with the heuristic spec, unchanged.",
    spec: uploaded.guess.spec,
  });
  const t2 = performance.now();
  const { report } = imported;
  return {
    name,
    rows: report.total,
    added: report.added,
    duplicates: report.exactDuplicates,
    suspects: report.suspects.length,
    uploadMs: t1 - t0,
    importMs: t2 - t1,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const client = new Client(options.url);
  await waitForHealth(options.url);
  await client.json("/api/auth/setup", {
    password: `bench-${randomBytes(12).toString("hex")}`,
    code: options.setupCode,
  });

  const accountIds = new Map<string, string>();
  async function account(details: BankFixtureAccount): Promise<string> {
    const key = JSON.stringify(details);
    const known = accountIds.get(key);
    if (known) return known;
    const { account: created } = await client.json<{ account: { id: string } }>("/api/accounts", details);
    accountIds.set(key, created.id);
    return created.id;
  }

  const results: Result[] = [];
  for (const fixture of BANK_FIXTURES) {
    const result = await importFile(client, await account(fixture.account), fixture.id, readBankFixture(fixture.id), fixture.filename);
    if (result.rows === 0 || result.added === 0) throw new Error(`${fixture.id}: nothing was imported`);
    results.push(result);
  }

  const bigAccount = await account({ org: "Example Bank", person: "Benchmark Person", type: "checking", currency: "EUR" });
  const big = await importFile(client, bigAccount, `synthetic-${options.rows}`, new TextEncoder().encode(syntheticStatement(options.rows)), "synthetic.csv");
  if (big.added !== options.rows) throw new Error(`synthetic: expected ${options.rows} rows added, got ${big.added}`);
  results.push(big);

  const ms = (value: number) => value.toFixed(0);
  const lines = [
    `### Import timings (${options.label}, Node ${process.versions.node} client, server ${options.url})`,
    "",
    "| statement | rows | added | exact dups | suspects | upload + parse (ms) | import (ms) |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...results.map((r) => `| ${r.name} | ${r.rows} | ${r.added} | ${r.duplicates} | ${r.suspects} | ${ms(r.uploadMs)} | ${ms(r.importMs)} |`),
    "",
    `Fixtures total: ${ms(results.slice(0, -1).reduce((sum, r) => sum + r.uploadMs + r.importMs, 0))} ms. ` +
      `Synthetic ${options.rows} rows: ${ms(big.uploadMs + big.importMs)} ms (${ms((options.rows / (big.uploadMs + big.importMs)) * 1000)} rows/s).`,
    "",
  ];
  const table = lines.join("\n");
  console.log(table);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, table + "\n");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
