import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { isLoopbackHost } from "../exposure";
import { safeNextPath } from "../auth/redirect";
import { isSameOrigin } from "../auth/origin";
import { jsonRequest, readBody, useTempHome } from "./helpers";

/**
 * Internal pre-review for the independent security review (#39): authentication, sessions,
 * brute force, the first-run setup code and CSRF. Each block names its probe in
 * docs/review/internal-pre-review.md. Synthetic passwords only.
 */
let proxyModule: typeof import("@/proxy");
let store: typeof import("@/lib/auth/store");
let session: typeof import("@/lib/auth/session");
let throttle: typeof import("@/lib/auth/throttle");
let setup: typeof import("@/app/api/auth/setup/route");
let login: typeof import("@/app/api/auth/login/route");
let setupCode: typeof import("@/lib/auth/setup-code");
let sessions: typeof import("@/lib/auth/sessions");
let logout: typeof import("@/app/api/auth/logout/route");
let signOutEverywhere: typeof import("@/app/api/auth/sessions/route");
let changePassword: typeof import("@/app/api/auth/password/route");

const PASSWORD = "synthetic review password";

beforeAll(async () => {
  useTempHome("security-auth");
  delete process.env.PENNYLOOM_PASSWORD;
  proxyModule = await import("@/proxy");
  store = await import("@/lib/auth/store");
  session = await import("@/lib/auth/session");
  throttle = await import("@/lib/auth/throttle");
  setup = await import("@/app/api/auth/setup/route");
  login = await import("@/app/api/auth/login/route");
  setupCode = await import("@/lib/auth/setup-code");
  sessions = await import("@/lib/auth/sessions");
  logout = await import("@/app/api/auth/logout/route");
  signOutEverywhere = await import("@/app/api/auth/sessions/route");
  changePassword = await import("@/app/api/auth/password/route");
});

beforeEach(() => throttle.recordSuccess());

function edge(method: string, path: string, headers: Record<string, string> = {}) {
  return proxyModule.proxy(
    new NextRequest(`http://localhost:3000${path}`, { method, headers: { host: "localhost:3000", ...headers } }),
  );
}
const passedThrough = (response: Response) => response.headers.get("x-middleware-next") === "1";
const SAME_ORIGIN = { origin: "http://localhost:3000" };
const cookieOf = (response: Response) => (response.headers.get("set-cookie") ?? "").split(";")[0];
const tokenOf = (response: Response) => cookieOf(response).split("=")[1] ?? "";

describe("P4 Host-header tricks around first-run setup", () => {
  it("treats only loopback names as loopback", () => {
    for (const host of ["localhost", "localhost:3000", "LOCALHOST:3000", "127.0.0.1", "127.8.9.10:80", "[::1]:3000", "app.localhost"]) {
      expect(isLoopbackHost(host), host).toBe(true);
    }
    for (const host of [
      "localhost.evil.example",
      "127.0.0.1.nip.io",
      "evil.example",
      "0.0.0.0:3000",
      "[::ffff:127.0.0.1]:3000",
      "192.168.1.10:3000",
      "127.0.0.1.:3000",
      "localhost:3000:evil",
    ]) {
      expect(isLoopbackHost(host), host).toBe(false);
    }
  });

  it("refuses setup without the code even when the request carries no Host header", async () => {
    setupCode.issueSetupCode(() => {});
    const request = new Request("http://localhost:3000/api/auth/setup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: PASSWORD }),
    });
    expect(request.headers.get("host")).toBeNull();
    const response = await setup.POST(request);
    expect(response.status).toBe(403);
    expect(store.isConfigured()).toBe(false);
  });

  it("refuses setup without the code for a non-loopback Host, as a DNS-rebinding page would send", async () => {
    for (const host of ["rebind.evil.example:3000", "localhost.evil.example"]) {
      const response = await setup.POST(jsonRequest("POST", "/api/auth/setup", { password: PASSWORD }, { host }));
      expect(response.status).toBe(403);
    }
    expect(store.isConfigured()).toBe(false);
  });

  it("FIXED (#115): sending Host: localhost no longer claims a fresh install without the setup code", async () => {
    const code = setupCode.issueSetupCode(() => {});
    const spoofed = await setup.POST(
      jsonRequest("POST", "/api/auth/setup", { password: PASSWORD }, { host: "localhost:3000", "x-forwarded-for": "203.0.113.7" }),
    );
    expect(spoofed.status).toBe(403);
    const guessed = await setup.POST(
      jsonRequest("POST", "/api/auth/setup", { password: PASSWORD, code: setupCode.generateSetupCode() }, { host: "localhost:3000" }),
    );
    expect(guessed.status).toBe(403);
    expect(store.isConfigured()).toBe(false);

    // guessing the code is charged to the login throttle
    throttle.recordSuccess();
    const guesses = await Promise.all(
      Array.from({ length: 12 }, () =>
        setup.POST(jsonRequest("POST", "/api/auth/setup", { password: PASSWORD, code: setupCode.generateSetupCode() })),
      ),
    );
    expect(guesses.filter((response) => response.status === 429).length).toBeGreaterThanOrEqual(7);
    expect((await setup.POST(jsonRequest("POST", "/api/auth/setup", { password: PASSWORD, code }))).status).toBe(429);

    throttle.recordSuccess();
    const owner = await setup.POST(jsonRequest("POST", "/api/auth/setup", { password: PASSWORD, code }));
    expect(owner.status).toBe(200);
    expect(store.isConfigured()).toBe(true);
  });
});

describe("P1 auth bypass at the proxy", () => {
  it("only lets the exact public paths through without a session", async () => {
    const variants = [
      "/api/mcp/",
      "/api/MCP",
      "/api/mcp/tokens",
      "/api/health/",
      "/api/health/../rules",
      "/api/auth/login/../../rules",
      "/api/health%2F..%2Frules",
      "/api/mcp%2F..%2Fsettings",
      "/login/../api/rules",
      "/setup/../api/export",
    ];
    for (const path of variants) {
      const response = await edge("GET", path);
      expect(passedThrough(response), path).toBe(false);
      expect([307, 401], path).toContain(response.status);
    }
  });

  it("does not accept an MCP bearer token in place of the session", async () => {
    const response = await edge("GET", "/api/export", { authorization: "Bearer plmcp_anything" });
    expect(response.status).toBe(401);
  });

  it("ignores a client-supplied bare-layout marker and forwarded headers", async () => {
    const response = await edge("GET", "/api/rules", {
      "x-pennyloom-bare": "1",
      "x-forwarded-for": "127.0.0.1",
      "x-forwarded-host": "localhost:3000",
      "x-middleware-subrequest": "middleware:middleware:middleware:middleware:middleware",
    });
    expect(response.status).toBe(401);
  });
});

describe("P2 session fixation and session lifetime", () => {
  it("never adopts a session value the client brings", async () => {
    const planted = "v1.eyJpYXQiOjEsImV4cCI6OTk5OTk5OTk5OX0.AAAA";
    expect(sessions.validateSession(planted)).toBeNull();
    const response = await login.POST(
      jsonRequest("POST", "/api/auth/login", { password: PASSWORD }, { cookie: `${session.SESSION_COOKIE}=${planted}` }),
    );
    expect(response.status).toBe(200);
    const issued = tokenOf(response);
    expect(issued).not.toBe(planted);
    expect(sessions.validateSession(issued)).not.toBeNull();
    // the planted value is still refused at the edge
    expect((await edge("GET", "/api/rules", { cookie: `${session.SESSION_COOKIE}=${planted}` })).status).toBe(401);
  });

  it("refuses a token signed under an earlier secret after the password changes", async () => {
    const before = tokenOf(await login.POST(jsonRequest("POST", "/api/auth/login", { password: PASSWORD })));
    await store.setPassword(PASSWORD);
    expect((await edge("GET", "/api/rules", { cookie: `${session.SESSION_COOKIE}=${before}` })).status).toBe(401);
  });

  it("FIXED (#116): a token copied before sign-out is refused after it", async () => {
    const token = tokenOf(await login.POST(jsonRequest("POST", "/api/auth/login", { password: PASSWORD })));
    const cookie = `${session.SESSION_COOKIE}=${token}`;
    expect(passedThrough(await edge("GET", "/api/rules", { cookie }))).toBe(true);
    expect((await logout.POST(jsonRequest("POST", "/api/auth/logout", {}, { cookie }))).status).toBe(200);
    // the copy still carries a valid signature and expiry, but its server-side session is gone
    expect(session.readSessionToken(store.sessionSecret(), token)).not.toBeNull();
    expect((await edge("GET", "/api/rules", { cookie })).status).toBe(401);
  });

  it("FIXED (#116): sign out everywhere refuses every earlier token and keeps the password", async () => {
    const tokens = await Promise.all(
      [1, 2, 3].map(async () => tokenOf(await login.POST(jsonRequest("POST", "/api/auth/login", { password: PASSWORD })))),
    );
    const caller = `${session.SESSION_COOKIE}=${tokens[0]}`;
    expect(passedThrough(await edge("DELETE", "/api/auth/sessions", { cookie: caller, ...SAME_ORIGIN }))).toBe(true);
    const response = await signOutEverywhere.DELETE();
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain(`${session.SESSION_COOKIE}=;`);
    for (const token of tokens) {
      expect((await edge("GET", "/api/rules", { cookie: `${session.SESSION_COOKIE}=${token}` })).status).toBe(401);
    }
    expect(sessions.listSessions(null)).toEqual([]);
    expect((await login.POST(jsonRequest("POST", "/api/auth/login", { password: PASSWORD }))).status).toBe(200);
  });

  it("sign out everywhere needs a session and a same-origin request", async () => {
    expect((await edge("DELETE", "/api/auth/sessions", SAME_ORIGIN)).status).toBe(401);
    const cookie = `${session.SESSION_COOKIE}=${sessions.createSession(null)}`;
    expect((await edge("DELETE", "/api/auth/sessions", { cookie, origin: "https://evil.example" })).status).toBe(403);
  });

  it("FIXED (#116): changing the password signs out every other session and keeps this one", async () => {
    const other = tokenOf(await login.POST(jsonRequest("POST", "/api/auth/login", { password: PASSWORD })));
    const mine = tokenOf(await login.POST(jsonRequest("POST", "/api/auth/login", { password: PASSWORD })));
    const NEW = "synthetic changed password";
    const wrong = await changePassword.POST(
      jsonRequest("POST", "/api/auth/password", { currentPassword: "not the password", newPassword: NEW }),
    );
    expect(wrong.status).toBe(401);
    const weak = await changePassword.POST(jsonRequest("POST", "/api/auth/password", { currentPassword: PASSWORD, newPassword: "short" }));
    expect(weak.status).toBe(422);
    const changed = await changePassword.POST(
      jsonRequest("POST", "/api/auth/password", { currentPassword: PASSWORD, newPassword: NEW }, { cookie: `${session.SESSION_COOKIE}=${mine}` }),
    );
    expect(changed.status).toBe(200);
    const fresh = tokenOf(changed);
    for (const token of [other, mine]) {
      expect((await edge("GET", "/api/rules", { cookie: `${session.SESSION_COOKIE}=${token}` })).status).toBe(401);
    }
    expect(passedThrough(await edge("GET", "/api/rules", { cookie: `${session.SESSION_COOKIE}=${fresh}` }))).toBe(true);
    expect(sessions.listSessions(fresh).map((row) => row.current)).toEqual([true]);
    expect((await login.POST(jsonRequest("POST", "/api/auth/login", { password: PASSWORD }))).status).toBe(401);
    throttle.recordSuccess();
    await store.setPassword(PASSWORD);
  });

  it("throttles guesses of the current password on the change route", async () => {
    const guesses = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        changePassword.POST(
          jsonRequest("POST", "/api/auth/password", { currentPassword: `wrong guess ${i}`, newPassword: "synthetic changed password" }),
        ),
      ),
    );
    const statuses = guesses.map((response) => response.status);
    expect(statuses.filter((status) => status === 401).length).toBeLessThanOrEqual(5);
    expect(statuses.filter((status) => status === 429).length).toBeGreaterThanOrEqual(7);
  });

  it("stores only a hash of the session id", async () => {
    const token = sessions.createSession("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0");
    const sid = session.readSessionToken(store.sessionSecret(), token)!.sid;
    const { getDb } = await import("@/db");
    const rows = getDb().$client.prepare("SELECT * FROM sessions").all() as Record<string, unknown>[];
    const dump = JSON.stringify(rows);
    expect(dump).not.toContain(sid);
    expect(dump).not.toContain(token);
    expect(rows.some((row) => row.id === sessions.hashSessionId(sid) && row.user_agent === "Firefox on Linux")).toBe(true);
  });
});

describe("P3 brute-force limits", () => {
  it("throttles parallel guesses, not only sequential ones (fixed in this review)", async () => {
    const guesses = Array.from({ length: 20 }, (_, i) =>
      login.POST(jsonRequest("POST", "/api/auth/login", { password: `wrong guess number ${i}` })),
    );
    const statuses = (await Promise.all(guesses)).map((response) => response.status);
    const reachedHash = statuses.filter((status) => status === 401).length;
    expect(reachedHash).toBeLessThanOrEqual(5);
    expect(statuses.filter((status) => status === 429).length).toBeGreaterThanOrEqual(15);
    // and the right password is refused while blocked
    expect((await login.POST(jsonRequest("POST", "/api/auth/login", { password: PASSWORD }))).status).toBe(429);
  });

  it("caps the password length so a huge password cannot make hashing slow", async () => {
    const started = Date.now();
    const response = await login.POST(jsonRequest("POST", "/api/auth/login", { password: "x".repeat(1_000_000) }));
    expect(response.status).toBe(401);
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("does not let a malformed body skip the throttle or crash the route", async () => {
    for (const body of ["{", "null", "[]", JSON.stringify({ password: { toString: 1 } })]) {
      const response = await login.POST(jsonRequest("POST", "/api/auth/login", body));
      expect([401, 422]).toContain(response.status);
    }
  });
});

describe("P5 CSRF on state-changing routes", () => {
  const cookie = () => `${session.SESSION_COOKIE}=${sessions.createSession(null)}`;

  it("blocks look-alike origins for every unsafe method", async () => {
    const origins = [
      "http://localhost:3001",
      "http://localhost:3000.evil.example",
      "http://localhost:3000@evil.example",
      "http://evil.example/?http://localhost:3000",
      "null",
    ];
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "post"]) {
      for (const origin of origins) {
        const response = await edge(method, "/api/rules", { cookie: cookie(), origin });
        expect(response.status, `${method} ${origin}`).toBe(403);
      }
    }
  });

  it("does not trust a same-origin Referer when the Origin is foreign", () => {
    expect(
      isSameOrigin("POST", { host: "localhost:3000", origin: "https://evil.example", referer: "http://localhost:3000/rules" }),
    ).toBe(false);
  });

  it("blocks cross-origin sign-in and sign-out (login CSRF)", async () => {
    for (const path of ["/api/auth/login", "/api/auth/logout", "/api/auth/setup"]) {
      expect((await edge("POST", path, { origin: "https://evil.example" })).status).toBe(403);
    }
  });

  it("answers OPTIONS without a session with 401, so no route is reachable through it", async () => {
    expect((await edge("OPTIONS", "/api/rules", { origin: "https://evil.example" })).status).toBe(401);
  });

  it("sets the session cookie HttpOnly and SameSite=Strict", async () => {
    const response = await login.POST(jsonRequest("POST", "/api/auth/login", { password: PASSWORD }));
    const header = (response.headers.get("set-cookie") ?? "").toLowerCase();
    expect(header).toContain("httponly");
    expect(header).toContain("samesite=strict");
    expect(header).toContain("path=/");
  });

  it("lets same-origin requests through", async () => {
    expect(passedThrough(await edge("POST", "/api/rules", { cookie: cookie(), ...SAME_ORIGIN }))).toBe(true);
  });
});

describe("P6 open redirect after sign-in (fixed in this review)", () => {
  it.each([
    "//evil.example",
    "/\\evil.example",
    "/\\/evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "https://evil.example",
    "javascript:alert(1)",
    "evil.example",
    "",
  ])("sends %j home", (next) => {
    expect(safeNextPath(next)).toBe("/");
  });

  it("keeps ordinary paths with their query and hash", () => {
    expect(safeNextPath("/review?status=suggested#row-3")).toBe("/review?status=suggested#row-3");
    expect(safeNextPath("/a/../transactions")).toBe("/transactions");
    expect(safeNextPath(undefined)).toBe("/");
  });
});

describe("P5 framing (clickjacking) headers (fixed in this review)", () => {
  it("refuses framing and MIME sniffing on every path", async () => {
    const config = (await import("../../../next.config")).default;
    const rules = await config.headers!();
    const all = rules.find((rule) => rule.source === "/:path*");
    const headers = Object.fromEntries((all?.headers ?? []).map((header) => [header.key.toLowerCase(), header.value]));
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("same-origin");
    // The CSP moved to the proxy so it can carry a per-request nonce (#117); see csp.test.ts.
    expect(headers["content-security-policy"]).toBeUndefined();
    const response = await edge("GET", "/login");
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  });
});

describe("error responses", () => {
  it("answer with JSON and no stack", async () => {
    const response = await login.POST(jsonRequest("POST", "/api/auth/login", "{"));
    const body = await readBody(response);
    expect(JSON.stringify(body)).not.toMatch(/at \w+ \(|node_modules|\/Users\/|\/home\//);
  });
});
