import { backupNow, backupOverview } from "@/lib/server/backups";
import { fail, json } from "@/lib/server/http";

/** Snapshots in `$TXN_HOME/backups`, newest first, plus the schedule. */
export async function GET() {
  try {
    return json(backupOverview());
  } catch (error) {
    return fail(error);
  }
}

/** Take a consistent snapshot of the whole database now (`VACUUM INTO`). */
export async function POST() {
  try {
    return json({ snapshot: backupNow() }, 201);
  } catch (error) {
    return fail(error);
  }
}
