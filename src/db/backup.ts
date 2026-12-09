import Database from "better-sqlite3";
import { chmodSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { PublicError } from "../lib/errors";
import { SCHEMA_VERSION, runMigrations } from "./migrate";
import { backupsDir, databasePath } from "./paths";

/**
 * Online backups with `VACUUM INTO`: a consistent copy of the whole database,
 * taken through a normal connection, so it is safe while the app runs with
 * WAL on (copying `db.sqlite` by hand is not).
 */

export const SNAPSHOT_REASONS = ["manual", "scheduled", "pre-migration", "pre-restore"] as const;
export type SnapshotReason = (typeof SNAPSHOT_REASONS)[number];

export interface Snapshot {
  name: string;
  path: string;
  reason: SnapshotReason;
  bytes: number;
  createdAt: string;
}

const SNAPSHOT_NAME =
  /^pennyloom-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z(?:-\d+)?-(manual|scheduled|pre-migration|pre-restore)\.sqlite$/;

/** The database was written by a newer Pennyloom; opening it could corrupt it. */
export class SchemaTooNewError extends PublicError {
  constructor(
    readonly found: number,
    readonly supported: number = SCHEMA_VERSION,
  ) {
    super(
      `The database has schema version ${found}, but this version of Pennyloom only understands up to ${supported}. ` +
        "It was written by a newer Pennyloom. Upgrade Pennyloom, or restore a backup made with this version.",
      503,
    );
    this.name = "SchemaTooNewError";
  }
}

function stamp(date: Date): string {
  return date.toISOString().replace(/[:.]/g, "-");
}

function parseSnapshotName(name: string): { reason: SnapshotReason; createdAt: string } | null {
  const match = SNAPSHOT_NAME.exec(name);
  if (!match) return null;
  const [, day, hh, mm, ss, ms, reason] = match;
  return { reason: reason as SnapshotReason, createdAt: `${day}T${hh}:${mm}:${ss}.${ms}Z` };
}

/** Writes a consistent copy of `sqlite` into `<home>/backups`. Not inside a transaction. */
export function createSnapshot(
  sqlite: Database.Database,
  home: string,
  reason: SnapshotReason,
  now: Date = new Date(),
): Snapshot {
  const dir = backupsDir(home);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  let name = `pennyloom-${stamp(now)}-${reason}.sqlite`;
  for (let n = 2; existsSync(join(dir, name)); n++) name = `pennyloom-${stamp(now)}-${n}-${reason}.sqlite`;
  const path = join(dir, name);
  // Write under a temporary name so a half-written file is never listed or restored.
  const partial = `${path}.partial`;
  rmSync(partial, { force: true });
  sqlite.prepare("VACUUM INTO ?").run(partial);
  chmodSync(partial, 0o600); // the full ledger: owner-only
  renameSync(partial, path);
  return { name, path, reason, bytes: statSync(path).size, createdAt: now.toISOString() };
}

/** Snapshots in `<home>/backups`, newest first. Files with other names are ignored. */
export function listSnapshots(home: string): Snapshot[] {
  const dir = backupsDir(home);
  if (!existsSync(dir)) return [];
  const snapshots: Snapshot[] = [];
  for (const name of readdirSync(dir)) {
    const parsed = parseSnapshotName(name);
    if (!parsed) continue;
    const path = join(dir, name);
    snapshots.push({ name, path, ...parsed, bytes: statSync(path).size });
  }
  return snapshots.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.name.localeCompare(a.name));
}

/** Keeps the newest `keep` snapshots of one reason and deletes older ones. Returns the deleted names. */
export function pruneSnapshots(home: string, reason: SnapshotReason, keep: number): string[] {
  const stale = listSnapshots(home)
    .filter((snapshot) => snapshot.reason === reason)
    .slice(Math.max(0, keep));
  for (const snapshot of stale) rmSync(snapshot.path, { force: true });
  return stale.map((snapshot) => snapshot.name);
}

/** How many automatic (scheduled and pre-migration) snapshots of each kind to keep. */
export function retentionCount(): number {
  const parsed = Number.parseInt(process.env.PENNYLOOM_BACKUP_KEEP ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 7;
}

/**
 * Opens the database at `<home>/db.sqlite` and brings it up to date:
 * - refuses a database whose `user_version` is newer than this code;
 * - snapshots an existing database before applying any migration;
 * - applies pending migrations.
 */
export function openDatabase(home: string): Database.Database {
  mkdirSync(home, { recursive: true });
  const sqlite = new Database(databasePath(home));
  try {
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("foreign_keys = ON");
    sqlite.pragma("busy_timeout = 5000");
    const version = sqlite.pragma("user_version", { simple: true }) as number;
    if (version > SCHEMA_VERSION) throw new SchemaTooNewError(version);
    if (version > 0 && version < SCHEMA_VERSION) {
      const snapshot = createSnapshot(sqlite, home, "pre-migration");
      console.info(
        `[pennyloom] migrating the database from schema ${version} to ${SCHEMA_VERSION}; backup at ${snapshot.path}`,
      );
      pruneSnapshots(home, "pre-migration", retentionCount());
    }
    runMigrations(sqlite);
    return sqlite;
  } catch (error) {
    sqlite.close();
    if (error instanceof SchemaTooNewError) console.error(`[pennyloom] ${databasePath(home)}: ${error.message}`);
    throw error;
  }
}

/** Checks that `file` is a readable, intact Pennyloom database this code can open. */
export function inspectBackup(file: string): { userVersion: number } {
  if (!existsSync(file)) throw new PublicError(`Backup not found: ${file}`);
  let source: Database.Database;
  try {
    source = new Database(file, { readonly: true, fileMustExist: true });
  } catch {
    throw new PublicError(`Not a SQLite database: ${file}`);
  }
  try {
    let check: string;
    try {
      check = source.pragma("quick_check", { simple: true }) as string;
    } catch {
      throw new PublicError(`Not a SQLite database: ${file}`);
    }
    if (check !== "ok") throw new PublicError(`The backup failed its integrity check: ${check}`);
    const userVersion = source.pragma("user_version", { simple: true }) as number;
    const tables = new Set(
      (source.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
        (row) => row.name,
      ),
    );
    if (userVersion < 1 || !tables.has("transactions") || !tables.has("accounts")) {
      throw new PublicError(`Not a Pennyloom database: ${file}`);
    }
    if (userVersion > SCHEMA_VERSION) throw new SchemaTooNewError(userVersion);
    // Pennyloom never creates triggers or views. One in a backup from somewhere else would run
    // inside the app on later writes (for example rewriting amounts or approving rules).
    const foreign = source
      .prepare("SELECT type, name FROM sqlite_master WHERE type IN ('trigger', 'view') ORDER BY type, name")
      .all() as { type: string; name: string }[];
    if (foreign.length > 0) {
      const list = foreign.map((item) => `${item.type} ${item.name}`).join(", ");
      throw new PublicError(`The backup contains objects Pennyloom never creates (${list}); refusing to restore it.`);
    }
    return { userVersion };
  } finally {
    source.close();
  }
}

export interface RestoreResult {
  database: string;
  userVersion: number;
  /** Snapshot of the database that was replaced, when there was one. */
  previous: Snapshot | null;
}

/**
 * Replaces `<home>/db.sqlite` with the snapshot at `file`. Run it with the app
 * stopped. An existing database is only replaced with `force`, and is first
 * saved as a `pre-restore` snapshot, so a restore never loses data. The
 * restored file is migrated forward on the next open (with its own
 * pre-migration snapshot).
 */
export function restoreSnapshot(file: string, home: string, options: { force?: boolean } = {}): RestoreResult {
  const { userVersion } = inspectBackup(file);
  const target = databasePath(home);
  mkdirSync(dirname(target), { recursive: true });

  let previous: Snapshot | null = null;
  if (existsSync(target)) {
    if (!options.force) {
      throw new PublicError(
        `${target} already exists. Re-run with --force to replace it; the current database is saved as a pre-restore snapshot first.`,
      );
    }
    const current = new Database(target, { fileMustExist: true });
    try {
      current.pragma("busy_timeout = 0");
      // Hold an exclusive lock for the rest of this connection: fails while the app has the database open.
      current.pragma("locking_mode = EXCLUSIVE");
      try {
        current.exec("BEGIN EXCLUSIVE");
        current.exec("COMMIT");
      } catch {
        throw new PublicError("The database is in use. Stop Pennyloom before restoring.");
      }
      previous = createSnapshot(current, home, "pre-restore");
    } finally {
      current.close();
    }
  }

  const staging = `${target}.restoring`;
  rmSync(staging, { force: true });
  const source = new Database(file, { readonly: true, fileMustExist: true });
  try {
    source.prepare("VACUUM INTO ?").run(staging);
  } finally {
    source.close();
  }
  for (const stale of [target, `${target}-wal`, `${target}-shm`]) rmSync(stale, { force: true });
  renameSync(staging, target);
  return { database: target, userVersion, previous };
}
