import { startSession } from "@/lib/auth/cookies";
import { isLoopbackHost } from "@/lib/exposure";
import { validatePassword } from "@/lib/auth/password";
import { setPassword } from "@/lib/auth/store";
import { bad, fail, json, readJson } from "@/lib/server/http";

/** First-run password. Only from the machine running the server, so a stranger who finds an
 * exposed fresh install cannot claim it; headless installs set PENNYLOOM_PASSWORD instead. */
export async function POST(request: Request) {
  try {
    // A request without a Host header (HTTP/1.0) must not count as loopback here.
    const host = request.headers.get("host");
    if (!host || !isLoopbackHost(host)) {
      return bad(
        "First-run setup is only allowed from the machine running the server (http://localhost:3000/setup), or set PENNYLOOM_PASSWORD.",
        403,
      );
    }
    const body = await readJson<{ password?: unknown }>(request);
    const problem = validatePassword(body.password);
    if (problem) return bad(problem, 422);
    const created = await setPassword(body.password as string, true);
    if (!created) return bad("A password is already set", 409);
    return startSession(json({ ok: true }), request);
  } catch (error) {
    return fail(error);
  }
}
