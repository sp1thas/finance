import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { jsonRequest, readBody, useTempHome } from "./helpers";

/**
 * Auth behaviour at the edge (src/proxy.ts) and in the auth routes. Every
 * route under /api/ except auth and MCP sits behind this proxy, so these tests
 * cover the unauthenticated and cross-origin behaviour of all of them.
 */
let proxyModule: typeof import("@/proxy");
let store: typeof import("@/lib/auth/store");
let session: typeof import("@/lib/auth/session");
let throttle: typeof import("@/lib/auth/throttle");
let setup: typeof import("@/app/api/auth/setup/route");
let login: typeof import("@/app/api/auth/login/route");
let logout: typeof import("@/app/api/auth/logout/route");
let setupCode: typeof import("@/lib/auth/setup-code");
let sessions: typeof import("@/lib/auth/sessions");

const PASSWORD = "correct horse battery staple";

beforeAll(async () => {
  useTempHome("proxy");
  delete process.env.PENNYLOOM_PASSWORD;
  proxyModule = await import("@/proxy");
  store = await import("@/lib/auth/store");
  session = await import("@/lib/auth/session");
  throttle = await import("@/lib/auth/throttle");
  setup = await import("@/app/api/auth/setup/route");
  login = await import("@/app/api/auth/login/route");
  logout = await import("@/app/api/auth/logout/route");
  setupCode = await import("@/lib/auth/setup-code");
  sessions = await import("@/lib/auth/sessions");
});

beforeEach(() => throttle.recordSuccess());

function edge(method: string, path: string, headers: Record<string, string> = {}) {
  return proxyModule.proxy(
    new NextRequest(`http://localhost:3000${path}`, { method, headers: { host: "localhost:3000", ...headers } }),
  );
}

const SAME_ORIGIN = { origin: "http://localhost:3000" };
const API_ROUTES = [
  "/api/accounts",
  "/api/categories",
  "/api/context",
  "/api/export",
  "/api/import",
  "/api/mcp/tokens",
  "/api/mcp/tokens/x",
  "/api/models",
  "/api/parsers/x",
  "/api/parsers/generate",
  "/api/parsers/preview",
  "/api/rules",
  "/api/rules/x",
  "/api/rules/compile",
  "/api/rules/duplicates",
  "/api/rules/improve",
  "/api/rules/propose",
  "/api/rules/test",
  "/api/settings",
  "/api/statements",
  "/api/statements/x",
  "/api/demo",
  "/api/suggest",
  "/api/transactions/x",
  "/api/transactions/bulk",
  "/api/transfers",
  "/api/transfers/x",
  "/api/transfers/auto",
  "/api/transfers/dismiss",
];

const passedThrough = (response: Response) => response.headers.get("x-middleware-next") === "1";

describe("before setup", () => {
  it("sends pages to /setup and answers API calls with 401", async () => {
    const page = await edge("GET", "/review");
    expect(page.status).toBe(307);
    expect(page.headers.get("location")).toBe("http://localhost:3000/setup");
    const api = await edge("GET", "/api/rules");
    expect(api.status).toBe(401);
    expect((await readBody(api)).error).toMatch(/Setup required/);
    expect(passedThrough(await edge("GET", "/setup"))).toBe(true);
    expect(passedThrough(await edge("POST", "/api/auth/setup", SAME_ORIGIN))).toBe(true);
  });

  it("only allows first-run setup with the printed code and a valid password", async () => {
    const code = setupCode.issueSetupCode(() => {});
    const missing = await setup.POST(jsonRequest("POST", "/api/auth/setup", { password: PASSWORD }));
    expect(missing.status).toBe(403);
    expect((await readBody(missing)).error).toMatch(/setup code/);
    const wrong = await setup.POST(jsonRequest("POST", "/api/auth/setup", { password: PASSWORD, code: "0000-0000" }));
    expect(wrong.status).toBe(403);
    const weak = await setup.POST(jsonRequest("POST", "/api/auth/setup", { password: "short", code }));
    expect(weak.status).toBe(422);
    const notJson = await setup.POST(jsonRequest("POST", "/api/auth/setup", "{nope"));
    expect(notJson.status).toBe(422);
    const login409 = await login.POST(jsonRequest("POST", "/api/auth/login", { password: PASSWORD }));
    expect(login409.status).toBe(409);
    expect(store.isConfigured()).toBe(false);
  });

  it("sets the password once, through a proxy's Host too, starts a session and forgets the code", async () => {
    const code = setupCode.issueSetupCode(() => {});
    const created = await setup.POST(
      jsonRequest(
        "POST",
        "/api/auth/setup",
        { password: PASSWORD, code: code.toLowerCase().replace(/-/g, " ") },
        { host: "ledger.example.com", origin: "https://ledger.example.com", "x-forwarded-proto": "https" },
      ),
    );
    expect(created.status).toBe(200);
    expect(setupCode.hasSetupCode()).toBe(false);
    const cookie = created.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`${session.SESSION_COOKIE}=`);
    expect(cookie.toLowerCase()).toContain("httponly");
    expect(cookie.toLowerCase()).toContain("samesite=strict");
    expect(cookie.toLowerCase()).toContain("secure");
    const again = await setup.POST(jsonRequest("POST", "/api/auth/setup", { password: PASSWORD, code }));
    expect(again.status).toBe(409);
  });

  it("marks the cookie Secure only over HTTPS", async () => {
    const response = await login.POST(jsonRequest("POST", "/api/auth/login", { password: PASSWORD }));
    expect((response.headers.get("set-cookie") ?? "").toLowerCase()).not.toContain("secure");
  });
});

describe("after setup", () => {
  const validCookie = () => `${session.SESSION_COOKIE}=${sessions.createSession("synthetic test agent")}`;

  it.each(API_ROUTES)("answers 401 for %s without a session", async (path) => {
    for (const method of ["GET", "POST"]) {
      const response = await edge(method, path, SAME_ORIGIN);
      expect(response.status).toBe(401);
      expect((await readBody(response)).error).toBe("Sign in required");
    }
  });

  it("redirects pages to /login with the original path", async () => {
    const response = await edge("GET", "/review?status=suggested");
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3000/login?next=%2Freview%3Fstatus%3Dsuggested");
    expect((await edge("GET", "/")).headers.get("location")).toBe("http://localhost:3000/login");
  });

  it("rejects a forged, expired or unknown session cookie", async () => {
    const expired = sessions.createSession(null, Date.now() - 1_000_000_000);
    const unknownSid = session.createSessionToken(store.sessionSecret(), "never-stored");
    const otherSecret = session.createSessionToken("another-secret", "never-stored");
    for (const value of ["garbage", expired, unknownSid, otherSecret]) {
      const response = await edge("GET", "/api/rules", { cookie: `${session.SESSION_COOKIE}=${value}` });
      expect(response.status).toBe(401);
    }
  });

  it("lets a signed-in browser through and strips a client-set bare-layout header", async () => {
    const response = await edge("GET", "/api/rules", { cookie: validCookie(), "x-pennyloom-bare": "1" });
    expect(passedThrough(response)).toBe(true);
    expect(response.headers.get("x-middleware-request-x-pennyloom-bare")).toBeNull();
    const loginPage = await edge("GET", "/login");
    expect(passedThrough(loginPage)).toBe(true);
    expect(loginPage.headers.get("x-middleware-request-x-pennyloom-bare")).toBe("1");
  });

  it("renders the printable report without the app chrome, only when signed in", async () => {
    const print = await edge("GET", "/reports/print", { cookie: validCookie() });
    expect(passedThrough(print)).toBe(true);
    expect(print.headers.get("x-middleware-request-x-pennyloom-bare")).toBe("1");
    const reports = await edge("GET", "/reports", { cookie: validCookie() });
    expect(reports.headers.get("x-middleware-request-x-pennyloom-bare")).toBeNull();
    const anonymous = await edge("GET", "/reports/print");
    expect(passedThrough(anonymous)).toBe(false);
  });

  it("blocks cross-origin state changes even with a valid session", async () => {
    const attempts: Record<string, string>[] = [{ origin: "https://evil.example" }, {}, { referer: "https://evil.example/page" }, { origin: "null" }];
    for (const headers of attempts) {
      const response = await edge("POST", "/api/rules", { cookie: validCookie(), ...headers });
      expect(response.status).toBe(403);
      expect((await readBody(response)).error).toBe("Cross-origin request blocked");
    }
    const page = await edge("POST", "/review", { origin: "https://evil.example" });
    expect(page.status).toBe(403);
    expect(await page.text()).toBe("Cross-origin request blocked");
    // Same origin passes, by Origin or by Referer.
    expect(passedThrough(await edge("POST", "/api/rules", { cookie: validCookie(), ...SAME_ORIGIN }))).toBe(true);
    expect(passedThrough(await edge("DELETE", "/api/rules/x", { cookie: validCookie(), referer: "http://localhost:3000/rules" }))).toBe(true);
  });

  it("leaves the MCP endpoint to its own bearer-token check", async () => {
    expect(passedThrough(await edge("POST", "/api/mcp", { origin: "https://claude.example" }))).toBe(true);
    // ...but not the token management routes under it
    expect((await edge("POST", "/api/mcp/tokens", { origin: "https://claude.example" })).status).toBe(403);
  });

  it("lets only reads of the health endpoint through without a session", async () => {
    expect(passedThrough(await edge("GET", "/api/health"))).toBe(true);
    expect(passedThrough(await edge("HEAD", "/api/health"))).toBe(true);
    expect((await edge("POST", "/api/health", SAME_ORIGIN)).status).toBe(401);
    expect((await edge("GET", "/api/health/x")).status).toBe(401);
  });

  it("logs in with the right password and throttles repeated failures", async () => {
    const wrong = await login.POST(jsonRequest("POST", "/api/auth/login", { password: "wrong password!!" }));
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get("set-cookie")).toBeNull();
    const missing = await login.POST(jsonRequest("POST", "/api/auth/login", {}));
    expect(missing.status).toBe(401);

    const ok = await login.POST(jsonRequest("POST", "/api/auth/login", { password: PASSWORD }, { "x-forwarded-proto": "https" }));
    expect(ok.status).toBe(200);
    const cookie = ok.headers.get("set-cookie") ?? "";
    expect(cookie.toLowerCase()).toContain("secure");
    const token = cookie.split(";")[0].slice(session.SESSION_COOKIE.length + 1);
    expect(sessions.validateSession(token)).not.toBeNull();

    for (let i = 0; i < 6; i += 1) await login.POST(jsonRequest("POST", "/api/auth/login", { password: "wrong password!!" }));
    const throttled = await login.POST(jsonRequest("POST", "/api/auth/login", { password: PASSWORD }));
    expect(throttled.status).toBe(429);
    expect(Number(throttled.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("logs out by deleting the session and expiring the cookie", async () => {
    const cookie = validCookie();
    const response = await logout.POST(jsonRequest("POST", "/api/auth/logout", {}, { cookie }));
    expect(response.status).toBe(200);
    const header = response.headers.get("set-cookie") ?? "";
    expect(header).toContain(`${session.SESSION_COOKIE}=;`);
    expect(header.toLowerCase()).toContain("max-age=0");
    expect((await edge("GET", "/api/rules", { cookie })).status).toBe(401);
    // without a cookie, or with a forged one, it still just clears the browser's cookie
    expect((await logout.POST(jsonRequest("POST", "/api/auth/logout", {}))).status).toBe(200);
    expect((await logout.POST(jsonRequest("POST", "/api/auth/logout", {}, { cookie: `${session.SESSION_COOKIE}=forged` }))).status).toBe(200);
  });

  it("changing the password signs everyone out", async () => {
    const before = validCookie();
    await store.setPassword("another long password");
    const response = await edge("GET", "/api/rules", { cookie: before });
    expect(response.status).toBe(401);
  });
});

describe("PENNYLOOM_PASSWORD", () => {
  it("is ignored when too short and never overrides an existing password", async () => {
    process.env.PENNYLOOM_PASSWORD = "short";
    await store.seedPasswordFromEnv();
    process.env.PENNYLOOM_PASSWORD = "a brand new env password";
    await store.seedPasswordFromEnv();
    const login409 = await login.POST(jsonRequest("POST", "/api/auth/login", { password: "a brand new env password" }));
    expect(login409.status).toBe(401);
    delete process.env.PENNYLOOM_PASSWORD;
  });
});
