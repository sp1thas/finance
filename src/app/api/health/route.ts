import { NextResponse } from "next/server";
import { getDb } from "@/db";

const NO_STORE = { "cache-control": "no-store" };

/**
 * Liveness for container healthchecks. Unauthenticated on purpose (see src/proxy.ts), so it
 * answers only `{ ok }`: no version, paths, counts or error text. It does open the database,
 * so a missing or read-only data volume shows up as unhealthy.
 */
export async function GET() {
  try {
    getDb().$client.prepare("select 1").get();
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    console.error("[health] database check failed", error);
    return NextResponse.json({ ok: false }, { status: 503, headers: NO_STORE });
  }
}
