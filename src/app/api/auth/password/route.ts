import { NextResponse } from "next/server";
import { startSession } from "@/lib/auth/cookies";
import { validatePassword, verifyPassword } from "@/lib/auth/password";
import { passwordHash, setPassword } from "@/lib/auth/store";
import { recordFailure, recordSuccess, retryAfterSeconds } from "@/lib/auth/throttle";
import { bad, fail, json, readJson } from "@/lib/server/http";

function tooMany(wait: number) {
  return NextResponse.json(
    { error: `Too many attempts. Try again in ${wait} seconds.` },
    { status: 429, headers: { "Retry-After": String(wait) } },
  );
}

/**
 * Changes the password (behind the sign-in, see src/proxy.ts). Needs the current password, which
 * counts against the login throttle. Every session ends (the secret rotates and every row in
 * `sessions` is deleted); this browser gets a fresh one, so only the others are signed out.
 */
export async function POST(request: Request) {
  try {
    const wait = retryAfterSeconds();
    if (wait > 0) return tooMany(wait);
    const stored = passwordHash();
    if (!stored) return bad("No password is set yet; open /setup first", 409);
    const body = await readJson<{ currentPassword?: unknown; newPassword?: unknown }>(request);
    const problem = validatePassword(body.newPassword);
    if (problem) return bad(problem, 422);

    // Checked and charged with no await in between, before the slow hash, as at sign-in, so
    // parallel guesses are throttled too.
    const blocked = retryAfterSeconds();
    if (blocked > 0) return tooMany(blocked);
    recordFailure();
    const ok = typeof body.currentPassword === "string" && (await verifyPassword(body.currentPassword, stored));
    if (!ok) return bad("Current password is incorrect", 401);
    recordSuccess();

    await setPassword(body.newPassword as string);
    return startSession(json({ ok: true }), request);
  } catch (error) {
    return fail(error);
  }
}
