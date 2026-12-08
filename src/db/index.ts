import type Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { openDatabase } from "./backup";
import { dataHome, databasePath } from "./paths";
import { seedDatabase } from "./seed";
import * as schema from "./schema";

/** Drizzle over the single better-sqlite3 connection, reachable as `$client` (backups use it). */
export type Db = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

export { dataHome, databasePath };

type GlobalCache = typeof globalThis & { __pennyloomDb?: Db };

function createDb(): Db {
  // Refuses a newer schema and snapshots the database before migrating it.
  const sqlite = openDatabase(dataHome());
  const db = drizzle(sqlite, { schema });
  seedDatabase(db);
  return db;
}

/** One connection per process, kept across Next's hot reloads. */
export function getDb(): Db {
  const cache = globalThis as GlobalCache;
  if (!cache.__pennyloomDb) cache.__pennyloomDb = createDb();
  return cache.__pennyloomDb;
}

export { schema };
