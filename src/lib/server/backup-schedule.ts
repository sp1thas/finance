import type Database from "better-sqlite3";
import { createSnapshot, listSnapshots, pruneSnapshots, retentionCount, type Snapshot } from "@/db/backup";

const HOUR_MS = 60 * 60 * 1000;

/** Hours between scheduled snapshots: `PENNYLOOM_BACKUP_INTERVAL_HOURS`, default 24, 0 turns them off. */
export function backupIntervalHours(): number {
  const raw = process.env.PENNYLOOM_BACKUP_INTERVAL_HOURS;
  if (raw === undefined || raw.trim() === "") return 24;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 24;
}

/**
 * Takes a scheduled snapshot when the newest one is older than the interval,
 * then prunes old scheduled snapshots. Returns the new snapshot, or null when
 * none was due. Based on the files on disk, so restarts neither skip nor
 * repeat a snapshot.
 */
export function runScheduledBackup(
  sqlite: Database.Database,
  home: string,
  options: { now?: Date; intervalHours?: number; keep?: number } = {},
): Snapshot | null {
  const now = options.now ?? new Date();
  const intervalHours = options.intervalHours ?? backupIntervalHours();
  if (intervalHours <= 0) return null;
  const latest = listSnapshots(home).find((snapshot) => snapshot.reason === "scheduled");
  if (latest && now.getTime() - Date.parse(latest.createdAt) < intervalHours * HOUR_MS) return null;
  const snapshot = createSnapshot(sqlite, home, "scheduled", now);
  pruneSnapshots(home, "scheduled", options.keep ?? retentionCount());
  return snapshot;
}

type ScheduleGlobal = typeof globalThis & { __pennyloomBackupTimer?: NodeJS.Timeout };

/** Checks hourly (and shortly after start) whether a scheduled snapshot is due. */
export function startBackupSchedule(): void {
  const cache = globalThis as ScheduleGlobal;
  if (cache.__pennyloomBackupTimer || backupIntervalHours() <= 0) return;

  const tick = async () => {
    try {
      const { getDb, dataHome } = await import("@/db");
      const snapshot = runScheduledBackup(getDb().$client, dataHome());
      if (snapshot) console.info(`[pennyloom] scheduled backup written: ${snapshot.path}`);
    } catch (error) {
      console.error("[pennyloom] scheduled backup failed:", error);
    }
  };

  cache.__pennyloomBackupTimer = setInterval(() => void tick(), HOUR_MS);
  cache.__pennyloomBackupTimer.unref();
  setTimeout(() => void tick(), 30_000).unref();
}
