import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { runMigrations } from "./migrate";
import { seedDatabase } from "./seed";
import * as schema from "./schema";

export type Db = BetterSQLite3Database<typeof schema>;

export function dataHome(): string {
  return process.env.TXN_HOME ?? join(homedir(), "finance-data");
}

export function databasePath(): string {
  return join(dataHome(), "db.sqlite");
}

type GlobalCache = typeof globalThis & { __ledgerlensDb?: Db };

function createDb(): Db {
  const home = dataHome();
  mkdirSync(home, { recursive: true });
  const sqlite = new Database(databasePath());
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  runMigrations(sqlite);
  const db = drizzle(sqlite, { schema });
  seedDatabase(db);
  return db;
}

/** One connection per process, kept across Next's hot reloads. */
export function getDb(): Db {
  const cache = globalThis as GlobalCache;
  if (!cache.__ledgerlensDb) cache.__ledgerlensDb = createDb();
  return cache.__ledgerlensDb;
}

export { schema };
