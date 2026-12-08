import { createSnapshot, listSnapshots, retentionCount, type Snapshot } from "@/db/backup";
import { dataHome, getDb } from "@/db";
import { backupIntervalHours } from "./backup-schedule";

/** What the UI and API show: no absolute paths, the files sit in `$TXN_HOME/backups`. */
export type SnapshotView = Omit<Snapshot, "path">;

const view = ({ path: _path, ...rest }: Snapshot): SnapshotView => rest;

export function backupOverview() {
  return {
    snapshots: listSnapshots(dataHome()).map(view),
    intervalHours: backupIntervalHours(),
    keep: retentionCount(),
  };
}

export function backupNow(): SnapshotView {
  return view(createSnapshot(getDb().$client, dataHome(), "manual"));
}
