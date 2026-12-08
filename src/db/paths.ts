import { homedir } from "node:os";
import { join } from "node:path";

/** Where all local data lives: `$TXN_HOME`, default `~/finance-data`. */
export function dataHome(): string {
  return process.env.TXN_HOME ?? join(homedir(), "finance-data");
}

export function databasePath(home: string = dataHome()): string {
  return join(home, "db.sqlite");
}

/** Snapshots made by `VACUUM INTO` (manual, scheduled, pre-migration, pre-restore). */
export function backupsDir(home: string = dataHome()): string {
  return join(home, "backups");
}
