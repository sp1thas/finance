import { getDb } from "@/db";
import { PublicError } from "@/lib/errors";
import { bufferBodyWithCap } from "@/lib/ingest/limits";
import { exportConfig, restoreConfig } from "@/lib/server/backup-config";
import { fail, json } from "@/lib/server/http";

const MAX_CONFIG_BYTES = 20_000_000;

/** Download parsers, rules, custom categories and context as JSON. */
export async function GET() {
  try {
    const backup = exportConfig(getDb().$client);
    const stamp = backup.exportedAt.slice(0, 10);
    return new Response(JSON.stringify(backup, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="pennyloom-config-${stamp}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return fail(error);
  }
}

/** Merge a config backup: adds what is missing, never overwrites or deletes. */
export async function POST(request: Request) {
  try {
    const body = await (await bufferBodyWithCap(request, MAX_CONFIG_BYTES)).text();
    let input: unknown;
    try {
      input = JSON.parse(body);
    } catch {
      throw new PublicError("The config backup is not valid JSON", 422);
    }
    return json({ restored: restoreConfig(getDb().$client, input) });
  } catch (error) {
    return fail(error);
  }
}
