import { NextResponse } from "next/server";
import { startSession } from "@/lib/auth/cookies";
import { validatePassword } from "@/lib/auth/password";
import { clearSetupCode, ensureSetupCode, verifySetupCode } from "@/lib/auth/setup-code";
import { isConfigured, setPassword } from "@/lib/auth/store";
import { recordFailure, recordSuccess, retryAfterSeconds } from "@/lib/auth/throttle";
import { bad, fail, json, readJson } from "@/lib/server/http";

function tooMany(wait: number) {
  return NextResponse.json(
    { error: `Too many attempts. Try again in ${wait} seconds.` },
    { status: 429, headers: { "Retry-After": String(wait) } },
  );
}

/**
 * First-run password. Requires the one-time setup code printed to the server log (#115), so only
 * someone who can read that log (the person running the server) can claim a fresh install, from
 * the same machine or through a reverse proxy. Headless installs set PENNYLOOM_PASSWORD instead.
 * The `Host` header is not consulted: any client chooses it freely.
 */
export async function POST(request: Request) {
  try {
    if (retryAfterSeconds() > 0) return tooMany(retryAfterSeconds());
    await ensureSetupCode();
    if (isConfigured()) return bad("A password is already set", 409);
    const body = await readJson<{ password?: unknown; code?: unknown }>(request);
    const problem = validatePassword(body.password);
    if (problem) return bad(problem, 422);

    // Charge the attempt before checking, as login does, so parallel guesses are throttled too.
    const wait = retryAfterSeconds();
    if (wait > 0) return tooMany(wait);
    recordFailure();
    if (!verifySetupCode(body.code)) {
      return bad(
        "The setup code is missing or incorrect. It is printed in the server log (docker logs, journalctl or the terminal running npm start).",
        403,
      );
    }

    const created = await setPassword(body.password as string, true);
    if (!created) return bad("A password is already set", 409);
    clearSetupCode();
    recordSuccess();
    return startSession(json({ ok: true }), request);
  } catch (error) {
    return fail(error);
  }
}
