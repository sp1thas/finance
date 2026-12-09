import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { listSnapshots, openDatabase } from "@/db/backup";
import { MIGRATIONS, SCHEMA_VERSION } from "@/db/migrate";
import { databasePath } from "@/db/paths";
import * as schema from "@/db/schema";
import { seedDatabase } from "@/db/seed";
import { V0_4_0_MIGRATIONS } from "./fixtures/migrations-v0.4.0";

/**
 * The documented upgrade path (docs/upgrading.md): a database created and used
 * by v0.4.0 is opened by the current code, which snapshots it, applies the
 * pending migrations and keeps every row. The old schema comes from the frozen
 * v0.4.0 migration set, not from the current migrations stopped early, so a
 * released migration edited in place would also show up here.
 */

type Sqlite = Database.Database;

const homes: string[] = [];
const open: Sqlite[] = [];

afterEach(() => {
  for (const sqlite of open.splice(0)) if (sqlite.open) sqlite.close();
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

const sha = (sql: string) => createHash("sha256").update(sql).digest("hex").slice(0, 12);

const T = "2026-02-01T10:00:00.000Z";

/** Creates `<home>/db.sqlite` the way v0.4.0 did, filled with synthetic rows. */
function v040Database(home: string): void {
  const db = new Database(databasePath(home));
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  for (const migration of V0_4_0_MIGRATIONS) {
    db.exec(migration.sql);
    db.pragma(`user_version = ${migration.version}`);
  }

  db.prepare(
    "INSERT INTO accounts (id, org, person, type, currency, created_at, is_demo) VALUES (?, ?, ?, ?, 'EUR', ?, ?)",
  ).run("acc-checking", "examplebank", "alex", "checking", T, 0);
  db.prepare(
    "INSERT INTO accounts (id, org, person, type, currency, created_at, is_demo) VALUES (?, ?, ?, ?, 'EUR', ?, ?)",
  ).run("acc-savings", "examplebank", "alex", "savings", T, 1);
  db.prepare(
    `INSERT INTO parsers (id, account_id, version, prompt, spec, header_signature, sample_header, status, created_at)
     VALUES ('prs1', 'acc-checking', 1, 'Comma separated, ISO dates.', ?, 'sig', 'Date,Details,Amount', 'active', ?)`,
  ).run(JSON.stringify({ delimiter: ",", columns: { date: "Date", description: "Details", amount: "Amount" } }), T);
  db.prepare(
    `INSERT INTO statements (id, account_id, filename, file_hash, raw, row_count, parser_id, status, created_at, imported_at, is_demo)
     VALUES ('st1', 'acc-checking', 'example-2026-01.csv', 'hash1', 'Date,Details,Amount', 3, 'prs1', 'imported', ?, ?, 0)`,
  ).run(T, T);
  db.prepare(
    `INSERT INTO categories (id, parent_id, path, name, depth, kind, is_seed, created_at)
     VALUES ('cat-custom', NULL, 'Expenses:Custom-leaf', 'Custom leaf', 4, 'leaf', 0, ?)`,
  ).run(T);

  const txn = db.prepare(
    `INSERT INTO transactions (id, account_id, statement_id, source_row, fingerprint, similarity_key, posted_at,
       amount_cents, description, vendor, category_id, category_path, source, status, created_at, updated_at)
     VALUES (?, ?, 'st1', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  txn.run("t1", "acc-checking", 1, "fp1", "coffee", "2026-01-05", -350, "EXAMPLE COFFEE SHOP 123", "Example Coffee",
    "cat-custom", "Expenses:Custom-leaf", "manual", "approved", T, T);
  txn.run("t2", "acc-checking", 2, "fp2", "transfer", "2026-01-10", -10000, "TRANSFER TO SAVINGS", null, null, null,
    null, "uncategorized", T, T);
  txn.run("t3", "acc-savings", 3, "fp3", "transfer", "2026-01-10", 10000, "TRANSFER FROM CHECKING", null, null, null,
    null, "uncategorized", T, T);
  db.prepare(
    "INSERT INTO transfers (id, debit_transaction_id, credit_transaction_id, score, status, method, created_at) VALUES ('tr1', 't2', 't3', 1, 'confirmed', 'auto', ?)",
  ).run(T);
  db.prepare("UPDATE transactions SET transfer_id = 'tr1' WHERE id IN ('t2', 't3')").run();

  db.prepare(
    `INSERT INTO rules (id, prompt_text, matcher, category_id, category_path, status, created_at, updated_at)
     VALUES ('r1', 'Coffee shops', ?, 'cat-custom', 'Expenses:Custom-leaf', 'approved', ?, ?)`,
  ).run(JSON.stringify({ all: [{ field: "description", op: "contains", value: "COFFEE" }] }), T, T);
  db.prepare(
    "INSERT INTO decisions (id, transaction_id, action, category_path, source, created_at) VALUES ('d1', 't1', 'approve', 'Expenses:Custom-leaf', 'manual', ?)",
  ).run(T);
  db.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('auth.passwordHash', 'scrypt$synthetic', ?)").run(T);
  db.prepare("INSERT INTO budgets (category_path, monthly_cents, updated_at) VALUES ('Expenses:Custom-leaf', 5000, ?)").run(T);
  db.prepare("INSERT INTO person_context (person, display_name, updated_at) VALUES ('alex', 'Alex Example', ?)").run(T);
  db.prepare("INSERT INTO household_context (id, name, updated_at) VALUES ('household', 'Example household', ?)").run(T);
  db.prepare(
    "INSERT INTO mcp_tokens (id, name, token_hash, prefix, created_at) VALUES ('tok1', 'laptop', 'deadbeef', 'pl_abcd', ?)",
  ).run(T);
  db.prepare(
    "INSERT INTO llm_calls (id, task, model, prompt_tokens, completion_tokens, cost_usd, created_at) VALUES ('l1', 'categorise', 'example/model', 10, 5, 0.001, ?)",
  ).run(T);
  db.close();
}

describe("upgrading a v0.4.0 database", () => {
  it("uses the v0.4.0 migrations exactly as released", () => {
    expect(V0_4_0_MIGRATIONS.map((m) => m.version)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    // Each frozen v0.4.0 migration is byte-identical to the one the current code ships.
    for (const old of V0_4_0_MIGRATIONS) {
      expect(sha(old.sql)).toBe(sha(MIGRATIONS[old.version - 1].sql));
    }
  });

  it("migrates on open, snapshots first and keeps every row", () => {
    const home = mkdtempSync(join(tmpdir(), "pennyloom-upgrade-v040-"));
    homes.push(home);
    v040Database(home);

    const sqlite = openDatabase(home);
    open.push(sqlite);
    seedDatabase(drizzle(sqlite, { schema }));

    expect(sqlite.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    expect(sqlite.pragma("foreign_key_check")).toEqual([]);
    expect(sqlite.pragma("integrity_check", { simple: true })).toBe("ok");

    // The pre-migration snapshot is the rollback path the upgrade guide describes.
    const snapshots = listSnapshots(home).filter((s) => s.reason === "pre-migration");
    expect(snapshots).toHaveLength(1);
    const snap = new Database(snapshots[0].path, { readonly: true });
    expect(snap.pragma("user_version", { simple: true })).toBe(7);
    expect(snap.prepare("SELECT count(*) AS n FROM transactions").get()).toEqual({ n: 3 });
    snap.close();

    const count = (table: string) =>
      (sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
    expect(count("accounts")).toBe(2);
    expect(count("transactions")).toBe(3);
    expect(count("transfers")).toBe(1);
    expect(count("rules")).toBe(1);
    expect(count("decisions")).toBe(1);
    expect(count("mcp_tokens")).toBe(1);
    expect(count("llm_calls")).toBe(1);

    expect(sqlite.prepare("SELECT id, is_demo FROM accounts ORDER BY id").all()).toEqual([
      { id: "acc-checking", is_demo: 0 },
      { id: "acc-savings", is_demo: 1 },
    ]);
    expect(
      sqlite
        .prepare("SELECT id, amount_cents, description, category_path, status, transfer_id FROM transactions ORDER BY id")
        .all(),
    ).toEqual([
      { id: "t1", amount_cents: -350, description: "EXAMPLE COFFEE SHOP 123", category_path: "Expenses:Custom-leaf", status: "approved", transfer_id: null },
      { id: "t2", amount_cents: -10000, description: "TRANSFER TO SAVINGS", category_path: null, status: "uncategorized", transfer_id: "tr1" },
      { id: "t3", amount_cents: 10000, description: "TRANSFER FROM CHECKING", category_path: null, status: "uncategorized", transfer_id: "tr1" },
    ]);
    // Columns added after v0.4.0 arrive empty rather than invented.
    expect(
      sqlite
        .prepare("SELECT id, row_count, opening_balance_cents, closing_balance_cents, balance_source FROM statements")
        .all(),
    ).toEqual([{ id: "st1", row_count: 3, opening_balance_cents: null, closing_balance_cents: null, balance_source: null }]);
    expect(sqlite.prepare("SELECT status, matcher FROM rules WHERE id = 'r1'").get()).toEqual({
      status: "approved",
      matcher: JSON.stringify({ all: [{ field: "description", op: "contains", value: "COFFEE" }] }),
    });
    expect(sqlite.prepare("SELECT value FROM settings WHERE key = 'auth.passwordHash'").get()).toEqual({
      value: "scrypt$synthetic",
    });
    expect(sqlite.prepare("SELECT monthly_cents FROM budgets").get()).toEqual({ monthly_cents: 5000 });
    expect(sqlite.prepare("SELECT display_name FROM person_context").get()).toEqual({ display_name: "Alex Example" });
    expect(sqlite.prepare("SELECT name FROM household_context").get()).toEqual({ name: "Example household" });
    // The owner's custom leaf survives seeding, exactly once.
    expect(sqlite.prepare("SELECT id, is_seed FROM categories WHERE path = 'Expenses:Custom-leaf'").all()).toEqual([
      { id: "cat-custom", is_seed: 0 },
    ]);
  });

  it("is a no-op the second time the upgraded database is opened", () => {
    const home = mkdtempSync(join(tmpdir(), "pennyloom-upgrade-v040-"));
    homes.push(home);
    v040Database(home);
    openDatabase(home).close();
    const again = openDatabase(home);
    open.push(again);
    expect(again.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    expect(listSnapshots(home).filter((s) => s.reason === "pre-migration")).toHaveLength(1);
  });
});
