import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { describe, expect, it } from "vitest";
import { MIGRATIONS, SCHEMA_VERSION, runMigrations } from "@/db/migrate";
import * as schema from "@/db/schema";

/**
 * Guards the single source of truth: the hand-written migrations in
 * `src/db/migrate.ts`. `schema.ts` (what Drizzle queries against) must
 * describe exactly what the migrations build, and an old database migrated
 * forward must end up identical to a fresh one.
 */

type Sqlite = Database.Database;

interface ColumnInfo {
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
}

interface IndexListRow {
  name: string;
  unique: number;
  origin: string;
  partial: number;
}

interface ForeignKeyRow {
  table: string;
  from: string;
  to: string;
  on_update: string;
  on_delete: string;
}

function tableNames(db: Sqlite): string[] {
  return (
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all() as { name: string }[]
  ).map((row) => row.name);
}

function normaliseDefault(value: string | null): string | null {
  if (value === null) return null;
  const lower = value.toLowerCase();
  // Drizzle writes boolean defaults as true/false; SQLite stores them as 1/0.
  if (lower === "true") return "1";
  if (lower === "false") return "0";
  return value;
}

/**
 * A logical description of the schema, read back from SQLite itself so both
 * sides are compared the same way. It ignores differences SQLite treats as
 * equivalent:
 * - column order (`ALTER TABLE ADD COLUMN` always appends);
 * - type-name case;
 * - NOT NULL on a primary-key column (Drizzle always emits it);
 * - the name of an index that backs a UNIQUE column constraint
 *   (`sqlite_autoindex_*` versus Drizzle's `<table>_<column>_unique`).
 */
function logicalSchema(db: Sqlite) {
  return tableNames(db).map((table) => {
    const columns = (db.pragma(`table_info(${JSON.stringify(table)})`) as ColumnInfo[])
      .map((c) => ({
        name: c.name,
        type: c.type.toLowerCase(),
        notNull: c.notnull === 1 || c.pk > 0,
        default: normaliseDefault(c.dflt_value),
        pk: c.pk,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    const indexes = (db.pragma(`index_list(${JSON.stringify(table)})`) as IndexListRow[])
      .filter((ix) => ix.origin !== "pk")
      .map((ix) => {
        const cols = (db.pragma(`index_info(${JSON.stringify(ix.name)})`) as { name: string }[]).map(
          (c) => c.name,
        );
        const implicit = ix.name.startsWith("sqlite_autoindex_") || ix.name.endsWith("_unique");
        return {
          name: implicit ? `(unique ${cols.join(",")})` : ix.name,
          columns: cols,
          unique: ix.unique === 1,
          partial: ix.partial === 1,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const foreignKeys = (db.pragma(`foreign_key_list(${JSON.stringify(table)})`) as ForeignKeyRow[])
      .map((fk) => ({
        from: fk.from,
        table: fk.table,
        to: fk.to,
        onUpdate: fk.on_update.toUpperCase(),
        onDelete: fk.on_delete.toUpperCase(),
      }))
      .sort((a, b) => a.from.localeCompare(b.from));

    return { table, columns, indexes, foreignKeys };
  });
}

/** Exact DDL text and column order as stored, for fresh-versus-upgraded checks. */
function physicalSchema(db: Sqlite) {
  const objects = db
    .prepare(
      "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
    )
    .all();
  const columns = tableNames(db).map((table) => ({
    table,
    columns: (db.pragma(`table_info(${JSON.stringify(table)})`) as ColumnInfo[]).map((c) => c.name),
  }));
  return { objects, columns, userVersion: db.pragma("user_version", { simple: true }) };
}

function migratedDb(target: number = SCHEMA_VERSION): Sqlite {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  runMigrations(db, target);
  return db;
}

async function drizzleDb(): Promise<Sqlite> {
  const empty = await generateSQLiteDrizzleJson({});
  const current = await generateSQLiteDrizzleJson(schema as unknown as Record<string, unknown>);
  const statements = await generateSQLiteMigration(empty, current);
  const db = new Database(":memory:");
  for (const sql of statements) db.exec(sql);
  return db;
}

describe("migrations", () => {
  it("are numbered 1..N without gaps", () => {
    expect(MIGRATIONS.map((m) => m.version)).toEqual(MIGRATIONS.map((_, i) => i + 1));
    expect(SCHEMA_VERSION).toBe(MIGRATIONS.length);
  });

  it("set user_version to the latest schema version", () => {
    const db = migratedDb();
    expect(db.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
  });

  it("are idempotent", () => {
    const db = migratedDb();
    const before = physicalSchema(db);
    runMigrations(db);
    expect(physicalSchema(db)).toEqual(before);
  });

  it("leave released migrations untouched (append a new one instead)", () => {
    // A released migration has already run on real databases; editing it
    // would make fresh and upgraded databases diverge silently. Add the hash
    // of a new migration here when you append it.
    const released: Record<number, string> = {
      1: "27abc99c57c8",
      2: "3c3a2331c36d",
      3: "f549cd059caf",
      4: "edff6bfdb93f",
      5: "527b4a2f78bd",
      6: "4cbc09333c2a",
      7: "3c4b97eae94f",
      8: "2f051da15e90",
      9: "becf78aa3907",
    };
    const actual = Object.fromEntries(
      MIGRATIONS.map((m) => [m.version, createHash("sha256").update(m.sql).digest("hex").slice(0, 12)]),
    );
    expect(actual).toEqual(released);
  });
});

describe("schema.ts matches the migrations", () => {
  it("declares the same tables, columns, types, defaults, indexes and foreign keys", async () => {
    const fromMigrations = logicalSchema(migratedDb());
    const fromDrizzle = logicalSchema(await drizzleDb());
    // If this fails you changed schema.ts without a migration (or the
    // reverse): append a migration to src/db/migrate.ts that makes the
    // database match schema.ts.
    expect(fromMigrations).toEqual(fromDrizzle);
  });
});

describe("upgrading an old database", () => {
  const earlier = Array.from({ length: SCHEMA_VERSION }, (_, v) => v);

  it.each(earlier)("from user_version %i ends identical to a fresh database", (version) => {
    const old = migratedDb(version);
    expect(old.pragma("user_version", { simple: true })).toBe(version);
    runMigrations(old);
    expect(physicalSchema(old)).toEqual(physicalSchema(migratedDb()));
  });

  it.each(earlier.filter((v) => v >= 1))("from user_version %i keeps existing rows", (version) => {
    const old = migratedDb(version);
    const now = "2025-01-01T00:00:00.000Z";
    old
      .prepare(
        "INSERT INTO accounts (id, org, person, type, currency, created_at) VALUES ('acc1', 'examplebank', 'alex', 'checking', 'EUR', ?)",
      )
      .run(now);
    old
      .prepare(
        `INSERT INTO transactions (id, account_id, fingerprint, similarity_key, posted_at, amount_cents,
           description, created_at, updated_at)
         VALUES ('txn1', 'acc1', 'fp1', 'coffee', '2025-01-02', -350, 'EXAMPLE COFFEE SHOP', ?, ?)`,
      )
      .run(now, now);
    old.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('k', 'v', ?)").run(now);

    runMigrations(old);

    expect(old.prepare("SELECT id, org FROM accounts").all()).toEqual([{ id: "acc1", org: "examplebank" }]);
    expect(old.prepare("SELECT id, amount_cents, transfer_id FROM transactions").all()).toEqual([
      { id: "txn1", amount_cents: -350, transfer_id: null },
    ]);
    expect(old.prepare("SELECT value FROM settings WHERE key = 'k'").get()).toEqual({ value: "v" });
  });
});
