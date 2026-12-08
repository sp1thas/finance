import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  SchemaTooNewError,
  createSnapshot,
  inspectBackup,
  listSnapshots,
  openDatabase,
  pruneSnapshots,
  restoreSnapshot,
} from "@/db/backup";
import { SCHEMA_VERSION, runMigrations } from "@/db/migrate";
import { backupsDir, databasePath } from "@/db/paths";
import * as schema from "@/db/schema";
import { seedDatabase } from "@/db/seed";
import { exportConfig, restoreConfig } from "@/lib/server/backup-config";
import { runScheduledBackup } from "@/lib/server/backup-schedule";

type Sqlite = Database.Database;

const homes: string[] = [];
const open: Sqlite[] = [];

function tempHome(): string {
  const home = mkdtempSync(join(tmpdir(), "pennyloom-backup-test-"));
  homes.push(home);
  return home;
}

/** Opens like the app does: checks, migrations, seed. */
function appDb(home: string): Sqlite {
  const sqlite = openDatabase(home);
  open.push(sqlite);
  seedDatabase(drizzle(sqlite, { schema }));
  return sqlite;
}

afterEach(() => {
  for (const sqlite of open.splice(0)) if (sqlite.open) sqlite.close();
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

const NOW = "2025-03-01T09:00:00.000Z";
const SPEC = JSON.stringify({
  delimiter: ",",
  columns: { date: "Date", description: "Details", amount: "Amount" },
  dateFormat: "YYYY-MM-DD",
});
const MATCHER = JSON.stringify({ all: [{ field: "description", op: "contains", value: "EXAMPLE GROCER" }] });

function leafPath(sqlite: Sqlite): string {
  return (sqlite.prepare("SELECT path FROM categories WHERE kind = 'leaf' ORDER BY path LIMIT 1").get() as {
    path: string;
  }).path;
}

/** Synthetic data in every table that holds user data. */
function fillWithFakeData(sqlite: Sqlite): void {
  const leaf = leafPath(sqlite);
  const leafId = (sqlite.prepare("SELECT id FROM categories WHERE path = ?").get(leaf) as { id: string }).id;
  const parent = sqlite.prepare("SELECT id, path, depth FROM categories WHERE kind = 'class' ORDER BY path LIMIT 1").get() as {
    id: string;
    path: string;
    depth: number;
  };
  const run = (sql: string, ...params: unknown[]) => sqlite.prepare(sql).run(...params);

  run(
    "INSERT INTO categories (id, parent_id, path, name, depth, kind, is_seed, created_at) VALUES ('cat-custom', ?, ?, 'Example-custom', ?, 'leaf', 0, ?)",
    parent.id,
    `${parent.path}:Example-custom`,
    parent.depth + 1,
    NOW,
  );
  run("INSERT INTO accounts (id, org, person, type, currency, created_at) VALUES ('acc-1', 'examplebank', 'alex', 'checking', 'EUR', ?)", NOW);
  run("INSERT INTO accounts (id, org, person, type, currency, created_at) VALUES ('acc-2', 'examplebank', 'alex', 'savings', 'EUR', ?)", NOW);
  run(
    "INSERT INTO parsers (id, account_id, version, prompt, spec, header_signature, sample_header, status, created_at) VALUES ('par-1', 'acc-1', 1, 'Comma separated, ISO dates.', ?, 'date|details|amount', 'Date,Details,Amount', 'approved', ?)",
    SPEC,
    NOW,
  );
  run(
    "INSERT INTO statements (id, account_id, filename, file_hash, raw, row_count, parser_id, status, created_at) VALUES ('st-1', 'acc-1', 'example.csv', 'hash-1', 'Date,Details,Amount\n2025-02-01,EXAMPLE GROCER,-12.50', 1, 'par-1', 'imported', ?)",
    NOW,
  );
  run(
    "INSERT INTO rules (id, prompt_text, matcher, category_id, category_path, status, created_at, updated_at) VALUES ('rule-1', 'Example grocer is groceries', ?, ?, ?, 'approved', ?, ?)",
    MATCHER,
    leafId,
    leaf,
    NOW,
    NOW,
  );
  const txn = (id: string, account: string, amount: number, description: string) =>
    run(
      `INSERT INTO transactions (id, account_id, statement_id, fingerprint, similarity_key, posted_at, amount_cents, description, category_id, category_path, status, created_at, updated_at)
       VALUES (?, ?, 'st-1', ?, ?, '2025-02-01', ?, ?, ?, ?, 'approved', ?, ?)`,
      id,
      account,
      `fp-${id}`,
      description.toLowerCase(),
      amount,
      description,
      leafId,
      leaf,
      NOW,
      NOW,
    );
  txn("txn-1", "acc-1", -1250, "EXAMPLE GROCER");
  txn("txn-2", "acc-1", -5000, "TRANSFER TO SAVINGS");
  txn("txn-3", "acc-2", 5000, "TRANSFER FROM CHECKING");
  run(
    "INSERT INTO transfers (id, debit_transaction_id, credit_transaction_id, score, created_at) VALUES ('tr-1', 'txn-2', 'txn-3', 1, ?)",
    NOW,
  );
  run("UPDATE transactions SET transfer_id = 'tr-1' WHERE id IN ('txn-2', 'txn-3')");
  run("INSERT INTO decisions (id, transaction_id, action, category_path, created_at) VALUES ('dec-1', 'txn-1', 'approved', ?, ?)", leaf, NOW);
  run(
    "INSERT INTO deleted_fingerprints (id, account_id, fingerprint, description, posted_at, amount_cents, deleted_at) VALUES ('del-1', 'acc-1', 'fp-x', 'EXAMPLE DUPLICATE', '2025-02-02', -100, ?)",
    NOW,
  );
  run("INSERT INTO person_context (person, display_name, net_salary_annual_cents, updated_at) VALUES ('alex', 'Alex Example', 3000000, ?)", NOW);
  run("INSERT INTO household_context (id, name, country, updated_at) VALUES ('household', 'Example household', 'XX', ?)", NOW);
  run("INSERT INTO budgets (category_path, monthly_cents, updated_at) VALUES (?, 40000, ?)", leaf, NOW);
  run("INSERT INTO llm_calls (id, task, model, ok, created_at) VALUES ('llm-1', 'categorize', 'example/model', 1, ?)", NOW);
  run("INSERT INTO mcp_tokens (id, name, token_hash, prefix, created_at) VALUES ('tok-1', 'Example client', 'hash', 'pl_abc', ?)", NOW);
  run("INSERT INTO mcp_audit (id, token_id, at, status) VALUES ('aud-1', 'tok-1', ?, 200)", NOW);
}

function dump(sqlite: Sqlite, tables?: readonly string[]): Record<string, unknown[]> {
  const names =
    tables ??
    (sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as {
      name: string;
    }[]).map((row) => row.name);
  return Object.fromEntries(names.map((name) => [name, sqlite.prepare(`SELECT * FROM "${name}" ORDER BY 1`).all()]));
}

describe("backup then restore", () => {
  it("reproduces the same data in an empty TXN_HOME", () => {
    const source = tempHome();
    const original = appDb(source);
    fillWithFakeData(original);
    const snapshot = createSnapshot(original, source, "manual");
    expect(snapshot.path.startsWith(backupsDir(source))).toBe(true);

    const target = tempHome();
    const result = restoreSnapshot(snapshot.path, target);
    expect(result.previous).toBeNull();
    const restored = appDb(target);

    expect(dump(restored)).toEqual(dump(original));
    expect(restored.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
  });

  it("captures rows still in the WAL while the app is running", () => {
    const home = tempHome();
    const live = appDb(home);
    fillWithFakeData(live);
    expect(existsSync(`${databasePath(home)}-wal`)).toBe(true);
    const snapshot = createSnapshot(live, home, "manual");
    if (process.platform !== "win32") expect(statSync(snapshot.path).mode & 0o777).toBe(0o600);
    const copy = new Database(snapshot.path, { readonly: true });
    open.push(copy);
    expect(copy.prepare("SELECT count(*) AS n FROM transactions").get()).toEqual({ n: 3 });
  });

  it("will not replace an existing database without --force", () => {
    const source = tempHome();
    const original = appDb(source);
    const snapshot = createSnapshot(original, source, "manual");
    const target = tempHome();
    appDb(target).close();
    expect(() => restoreSnapshot(snapshot.path, target)).toThrow(/already exists/);
  });

  it("with --force keeps the replaced database as a pre-restore snapshot", () => {
    const source = tempHome();
    const original = appDb(source);
    fillWithFakeData(original);
    const snapshot = createSnapshot(original, source, "manual");

    const target = tempHome();
    const existing = appDb(target);
    existing.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('marker', '\"before\"', ?)").run(NOW);
    existing.close();

    const result = restoreSnapshot(snapshot.path, target, { force: true });
    expect(result.previous?.reason).toBe("pre-restore");
    const kept = new Database(result.previous!.path, { readonly: true });
    open.push(kept);
    expect(kept.prepare("SELECT value FROM settings WHERE key = 'marker'").get()).toEqual({ value: '"before"' });
    expect(dump(appDb(target))).toEqual(dump(original));
  });

  it("refuses to restore while the app has the database open", () => {
    const source = tempHome();
    const snapshot = createSnapshot(appDb(source), source, "manual");
    const target = tempHome();
    appDb(target); // stays open, like a running server
    expect(() => restoreSnapshot(snapshot.path, target, { force: true })).toThrow(/Stop Pennyloom/);
  });

  it("rejects files that are not Pennyloom backups", () => {
    const home = tempHome();
    const junk = join(home, "junk.sqlite");
    writeFileSync(junk, "definitely not sqlite");
    expect(() => inspectBackup(junk)).toThrow(/Not a SQLite database/);

    const other = join(home, "other.sqlite");
    const db = new Database(other);
    db.exec("CREATE TABLE notes (id INTEGER)");
    db.close();
    expect(() => inspectBackup(other)).toThrow(/Not a Pennyloom database/);
  });

  it("rejects a backup from a newer schema", () => {
    const home = tempHome();
    const snapshot = createSnapshot(appDb(home), home, "manual");
    const db = new Database(snapshot.path);
    db.pragma(`user_version = ${SCHEMA_VERSION + 1}`);
    db.close();
    expect(() => inspectBackup(snapshot.path)).toThrow(SchemaTooNewError);
  });
});

describe("opening the database", () => {
  it("backs up an older database before migrating it", () => {
    const home = tempHome();
    const old = new Database(databasePath(home));
    runMigrations(old, 3);
    old.prepare("INSERT INTO accounts (id, org, person, type, created_at) VALUES ('acc-1', 'examplebank', 'alex', 'checking', ?)").run(NOW);
    old.close();

    const sqlite = appDb(home);
    expect(sqlite.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);

    const backups = listSnapshots(home);
    expect(backups).toHaveLength(1);
    expect(backups[0].reason).toBe("pre-migration");
    const before = new Database(backups[0].path, { readonly: true });
    open.push(before);
    expect(before.pragma("user_version", { simple: true })).toBe(3);
    expect(before.prepare("SELECT id FROM accounts").all()).toEqual([{ id: "acc-1" }]);
  });

  it("makes no backup for a new or up-to-date database", () => {
    const home = tempHome();
    appDb(home).close();
    appDb(home).close();
    expect(listSnapshots(home)).toEqual([]);
  });

  it("refuses a database written by a newer Pennyloom, with a clear message", () => {
    const home = tempHome();
    const newer = new Database(databasePath(home));
    runMigrations(newer);
    newer.pragma(`user_version = ${SCHEMA_VERSION + 1}`);
    newer.close();

    expect(() => openDatabase(home)).toThrow(SchemaTooNewError);
    expect(() => openDatabase(home)).toThrow(
      `schema version ${SCHEMA_VERSION + 1}, but this version of Pennyloom only understands up to ${SCHEMA_VERSION}`,
    );
    const check = new Database(databasePath(home), { readonly: true });
    open.push(check);
    expect(check.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION + 1);
    expect(listSnapshots(home)).toEqual([]);
  });
});

describe("snapshot retention and schedule", () => {
  it("prunes only the oldest snapshots of one kind", () => {
    const home = tempHome();
    const sqlite = appDb(home);
    for (let day = 1; day <= 4; day++) createSnapshot(sqlite, home, "scheduled", new Date(`2025-01-0${day}T00:00:00Z`));
    createSnapshot(sqlite, home, "manual", new Date("2024-12-01T00:00:00Z"));

    expect(pruneSnapshots(home, "scheduled", 2)).toHaveLength(2);
    const left = listSnapshots(home);
    expect(left.filter((s) => s.reason === "scheduled").map((s) => s.createdAt)).toEqual([
      "2025-01-04T00:00:00.000Z",
      "2025-01-03T00:00:00.000Z",
    ]);
    expect(left.filter((s) => s.reason === "manual")).toHaveLength(1);
  });

  it("takes a scheduled snapshot only when one is due, and applies retention", () => {
    const home = tempHome();
    const sqlite = appDb(home);
    const at = (iso: string) => runScheduledBackup(sqlite, home, { now: new Date(iso), intervalHours: 24, keep: 2 });

    expect(at("2025-01-01T00:00:00Z")).not.toBeNull();
    expect(at("2025-01-01T12:00:00Z")).toBeNull();
    expect(at("2025-01-02T00:00:00Z")).not.toBeNull();
    expect(at("2025-01-03T01:00:00Z")).not.toBeNull();
    expect(listSnapshots(home).map((s) => s.createdAt)).toEqual(["2025-01-03T01:00:00.000Z", "2025-01-02T00:00:00.000Z"]);
    expect(runScheduledBackup(sqlite, home, { now: new Date("2025-02-01T00:00:00Z"), intervalHours: 0 })).toBeNull();
  });
});

const CONFIG_TABLES = ["accounts", "parsers", "rules", "person_context", "household_context", "budgets"] as const;

describe("config backup (JSON)", () => {
  it("round-trips parsers, rules, custom categories and context into an empty TXN_HOME", () => {
    const source = appDb(tempHome());
    fillWithFakeData(source);
    const backup = JSON.parse(JSON.stringify(exportConfig(source)));
    expect(backup.tables.categories.map((row: { path: string }) => row.path)).toEqual([
      expect.stringMatching(/:Example-custom$/),
    ]);

    const target = appDb(tempHome());
    const counts = restoreConfig(target, backup);
    expect(counts.accounts).toEqual({ added: 2, skipped: 0 });
    expect(counts.rules).toEqual({ added: 1, skipped: 0 });
    expect(dump(target, CONFIG_TABLES)).toEqual(dump(source, CONFIG_TABLES));
    const custom = "SELECT path, name, depth, kind, is_seed FROM categories WHERE is_seed = 0";
    expect(target.prepare(custom).all()).toEqual(source.prepare(custom).all());

    // A second restore adds nothing.
    const again = restoreConfig(target, backup);
    expect(Object.values(again).every((c) => c.added === 0)).toBe(true);
  });

  it("never overwrites existing rows and maps accounts by identity", () => {
    const source = appDb(tempHome());
    fillWithFakeData(source);
    const backup = exportConfig(source);

    const target = appDb(tempHome());
    target
      .prepare("INSERT INTO accounts (id, org, person, type, currency, created_at) VALUES ('other-id', 'examplebank', 'alex', 'checking', 'EUR', ?)")
      .run(NOW);
    target
      .prepare("INSERT INTO person_context (person, display_name, updated_at) VALUES ('alex', 'Kept as is', ?)")
      .run(NOW);

    restoreConfig(target, backup);
    expect(target.prepare("SELECT display_name FROM person_context WHERE person = 'alex'").get()).toEqual({
      display_name: "Kept as is",
    });
    expect(target.prepare("SELECT account_id FROM parsers WHERE id = 'par-1'").get()).toEqual({ account_id: "other-id" });
  });

  it("skips rules with an invalid or unsafe matcher and parsers with an invalid spec", () => {
    const source = appDb(tempHome());
    fillWithFakeData(source);
    const backup = exportConfig(source);
    backup.tables.rules[0].matcher = JSON.stringify({ all: [{ field: "description", op: "regex", value: "(a+)+$" }] });
    backup.tables.parsers[0].spec = JSON.stringify({ delimiter: "," });

    const target = appDb(tempHome());
    const counts = restoreConfig(target, backup);
    expect(counts.rules).toEqual({ added: 0, skipped: 1 });
    expect(counts.parsers).toEqual({ added: 0, skipped: 1 });
  });

  it("rejects something that is not a config backup", () => {
    const target = appDb(tempHome());
    expect(() => restoreConfig(target, { hello: "world" })).toThrow(/Not a Pennyloom config backup/);
    const newer = { ...exportConfig(target), schemaVersion: SCHEMA_VERSION + 1 };
    expect(() => restoreConfig(target, newer)).toThrow(/newer Pennyloom/);
  });
});
