import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { contentSecurityPolicy, createNonce } from "../csp";
import { useTempHome } from "./helpers";

/** Nonce-based Content-Security-Policy set by the proxy (#117). */
let proxyModule: typeof import("@/proxy");
let store: typeof import("@/lib/auth/store");
let sessions: typeof import("@/lib/auth/sessions");
let session: typeof import("@/lib/auth/session");

beforeAll(async () => {
  useTempHome("csp");
  process.env.PENNYLOOM_PASSWORD = "synthetic csp password";
  proxyModule = await import("@/proxy");
  store = await import("@/lib/auth/store");
  sessions = await import("@/lib/auth/sessions");
  session = await import("@/lib/auth/session");
  await store.seedPasswordFromEnv();
  delete process.env.PENNYLOOM_PASSWORD;
});

function directives(policy: string): Record<string, string[]> {
  return Object.fromEntries(
    policy
      .split(";")
      .map((part) => part.trim().split(/\s+/))
      .filter((tokens) => tokens[0])
      .map(([name, ...values]) => [name, values]),
  );
}

function edge(path: string, headers: Record<string, string> = {}, method = "GET") {
  return proxyModule.proxy(
    new NextRequest(`http://localhost:3000${path}`, { method, headers: { host: "localhost:3000", ...headers } }),
  );
}

const nonceOf = (policy: string) => /'nonce-([^']+)'/.exec(policy)?.[1];

describe("contentSecurityPolicy", () => {
  it("allows only nonce-bearing scripts in production, with no unsafe script sources", () => {
    const policy = directives(contentSecurityPolicy("abc123", false));
    expect(policy["script-src"]).toEqual(["'self'", "'nonce-abc123'", "'strict-dynamic'"]);
    expect(policy["style-src"]).toEqual(["'self'", "'nonce-abc123'"]);
    expect(policy["style-src-attr"]).toEqual(["'unsafe-inline'"]);
    expect(policy["default-src"]).toEqual(["'self'"]);
    expect(policy["connect-src"]).toEqual(["'self'"]);
    expect(policy["object-src"]).toEqual(["'none'"]);
    expect(policy["base-uri"]).toEqual(["'self'"]);
    expect(policy["form-action"]).toEqual(["'self'"]);
    expect(policy["frame-ancestors"]).toEqual(["'none'"]);
    expect(contentSecurityPolicy("abc123", false)).not.toMatch(/unsafe-eval|https?:|\*/);
  });

  it("relaxes only eval and inline styles for next dev", () => {
    const policy = directives(contentSecurityPolicy("abc123", true));
    expect(policy["script-src"]).toContain("'unsafe-eval'");
    expect(policy["script-src"]).not.toContain("'unsafe-inline'");
    expect(policy["style-src"]).toEqual(["'self'", "'unsafe-inline'"]);
  });

  it("makes a fresh, unguessable nonce each time", () => {
    const nonces = new Set(Array.from({ length: 100 }, createNonce));
    expect(nonces.size).toBe(100);
    for (const nonce of nonces) expect(Buffer.from(nonce, "base64")).toHaveLength(16);
  });
});

describe("the proxy", () => {
  const cookie = () => `${session.SESSION_COOKIE}=${sessions.createSession(null)}`;

  it("sends the policy with a nonce on a page response and hands the same nonce to the renderer", async () => {
    const response = await edge("/transactions", { cookie: cookie() });
    expect(response.headers.get("x-middleware-next")).toBe("1");
    const sent = response.headers.get("content-security-policy") ?? "";
    expect(sent).toContain("script-src 'self' 'nonce-");
    expect(sent).toContain("'strict-dynamic'");
    const nonce = nonceOf(sent);
    expect(nonce).toBeTruthy();
    // Next.js reads the nonce from the forwarded request header while rendering.
    expect(response.headers.get("x-middleware-request-content-security-policy")).toBe(sent);
  });

  it("uses a different nonce for every request", async () => {
    const a = nonceOf((await edge("/login")).headers.get("content-security-policy") ?? "");
    const b = nonceOf((await edge("/login")).headers.get("content-security-policy") ?? "");
    expect(a).toBeTruthy();
    expect(a).not.toBe(b);
  });

  it("ignores a policy the client sends, so a client cannot choose the nonce", async () => {
    const planted = "script-src 'nonce-chosen-by-client'";
    const response = await edge("/login", { "content-security-policy": planted });
    const forwarded = response.headers.get("x-middleware-request-content-security-policy") ?? "";
    expect(forwarded).not.toContain("chosen-by-client");
    expect(forwarded).toBe(response.headers.get("content-security-policy"));
  });

  it("covers redirects, refusals, API answers and the endpoints that skip sign-in", async () => {
    const cases = [
      await edge("/review"),
      await edge("/api/rules"),
      await edge("/api/rules", { origin: "https://evil.example" }, "POST"),
      await edge("/api/health"),
      await edge("/api/mcp", {}, "POST"),
    ];
    expect(cases.map((response) => response.status)).toEqual([307, 401, 403, 200, 200]);
    for (const response of cases) {
      expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    }
  });
});
