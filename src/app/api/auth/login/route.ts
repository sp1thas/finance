import { NextResponse } from "next/server";
import { startSession } from "@/lib/auth/cookies";
import { verifyPassword } from "@/lib/auth/password";
import { passwordHash, seedPasswordFromEnv } from "@/lib/auth/store";
import { recordFailure, recordSuccess, retryAfterSeconds } from "@/lib/auth/throttle";
import { bad, fail, json, readJson } from "@/lib/server/http";

function tooMany(wait: number) {
  return NextResponse.json(
    { error: `Too many attempts. Try again in ${wait} seconds.` },
    { status: 429, headers: { "Retry-After": String(wait) } },
  );
}

export async function POST(request: Request) {
  try {
    if (retryAfterSeconds() > 0) return tooMany(retryAfterSeconds());
    await seedPasswordFromEnv();
    const stored = passwordHash();
    if (!stored) return bad("No password is set yet; open /setup first", 409);
    const body = await readJson<{ password?: unknown }>(request);

    // Check and charge the attempt with no await in between, before the slow hash. Otherwise
    // guesses sent in parallel all pass the check while the first ones are still hashing, and
    // the throttle never sees them (security review, #39).
    const wait = retryAfterSeconds();
    if (wait > 0) return tooMany(wait);
    recordFailure();

    const ok = typeof body.password === "string" && (await verifyPassword(body.password, stored));
    if (!ok) return bad("Incorrect password", 401);
    recordSuccess();
    return startSession(json({ ok: true }), request);
  } catch (error) {
    return fail(error);
  }
}
