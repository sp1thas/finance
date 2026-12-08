/**
 * Backup and restore from the command line.
 *
 *   npm run backup                          snapshot $TXN_HOME/db.sqlite into $TXN_HOME/backups
 *   npm run backup -- --config out.json     also write parsers, rules and context as JSON
 *   npm run restore -- <snapshot.sqlite>    restore into an empty $TXN_HOME (stop the app first)
 *   npm run restore -- <snapshot.sqlite> --force
 *                                           replace an existing database (saved as a pre-restore snapshot first)
 *   npm run restore -- --config in.json     merge a config backup (adds missing rows, never overwrites)
 */
import Database from "better-sqlite3";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createSnapshot, openDatabase, restoreSnapshot } from "../src/db/backup";
import { databasePath, dataHome } from "../src/db/paths";
import { seedDatabase } from "../src/db/seed";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "../src/db/schema";
import { exportConfig, restoreConfig } from "../src/lib/server/backup-config";

function option(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  if (at === -1) return undefined;
  const value = args[at + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} needs a file name`);
  return value;
}

function backup(args: string[]): void {
  const home = dataHome();
  const file = databasePath(home);
  if (!existsSync(file)) throw new Error(`No database at ${file}. Set TXN_HOME to the data directory.`);
  const sqlite = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const snapshot = createSnapshot(sqlite, home, "manual");
    console.log(`Snapshot written: ${snapshot.path} (${snapshot.bytes} bytes)`);
    const configOut = option(args, "--config");
    if (configOut) {
      writeFileSync(resolve(configOut), `${JSON.stringify(exportConfig(sqlite), null, 2)}\n`, { mode: 0o600 });
      console.log(`Config written: ${resolve(configOut)}`);
    }
  } finally {
    sqlite.close();
  }
}

function restore(args: string[]): void {
  const home = dataHome();
  const configIn = option(args, "--config");
  if (configIn) {
    const input: unknown = JSON.parse(readFileSync(resolve(configIn), "utf8"));
    const sqlite = openDatabase(home);
    try {
      seedDatabase(drizzle(sqlite, { schema }));
      const counts = restoreConfig(sqlite, input);
      for (const [table, { added, skipped }] of Object.entries(counts)) {
        console.log(`${table.padEnd(18)} added ${added}, skipped ${skipped}`);
      }
    } finally {
      sqlite.close();
    }
    return;
  }

  const source = args.find((arg) => !arg.startsWith("--"));
  if (!source) throw new Error("Usage: npm run restore -- <snapshot.sqlite> [--force] | --config <file.json>");
  const result = restoreSnapshot(resolve(source), home, { force: args.includes("--force") });
  if (result.previous) console.log(`Previous database saved as ${result.previous.path}`);
  // Open once so an older snapshot is migrated now, with its own pre-migration backup.
  openDatabase(home).close();
  console.log(`Restored ${resolve(source)} into ${result.database} (schema ${result.userVersion}).`);
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === "backup") backup(args);
  else if (command === "restore") restore(args);
  else throw new Error("Usage: backup.ts backup|restore [options]");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
