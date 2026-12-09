import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useTempHome } from "./helpers";

/**
 * Internal pre-review (#39), probe P7: what an MCP bearer token can and cannot do at /api/mcp.
 */
let tokens: typeof import("../mcp/tokens");
let route: typeof import("@/app/api/mcp/route");
let db: typeof import("@/db");
const raw = () => db.getDb().$client;

beforeAll(async () => {
  useTempHome("security-mcp");
  db = await import("@/db");
  tokens = await import("../mcp/tokens");
  route = await import("@/app/api/mcp/route");
});

const resetRateLimits = () => {
  (globalThis as { __pennyloomMcpRate?: Map<string, number[]> }).__pennyloomMcpRate = new Map();
};
beforeEach(resetRateLimits);
afterEach(() => vi.restoreAllMocks());

const HEADERS = { "content-type": "application/json", accept: "application/json, text/event-stream" };

function call(authorization: string | null, body: unknown, extra: Record<string, string> = {}) {
  return route.POST(
    new Request("http://localhost:3000/api/mcp", {
      method: "POST",
      headers: { ...HEADERS, ...(authorization === null ? {} : { authorization }), ...extra },
      body: JSON.stringify(body),
    }),
  );
}

const listTools = { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} };
const auditCount = (where = "1 = 1") =>
  (raw().prepare(`SELECT count(*) AS n FROM mcp_audit WHERE ${where}`).get() as { n: number }).n;

describe("P7 MCP token scope", () => {
  it("accepts the bearer scheme in any case and refuses other schemes", async () => {
    const { token } = tokens.createToken("scheme");
    expect((await call(`bearer ${token}`, listTools)).status).toBe(200);
    expect((await call(`BEARER   ${token}  `, listTools)).status).toBe(200);
    expect((await call(`Basic ${Buffer.from(`x:${token}`).toString("base64")}`, listTools)).status).toBe(401);
    expect((await call(token, listTools)).status).toBe(401);
  });

  it("refuses a token whose stored scope is anything but read", async () => {
    const { token, record } = tokens.createToken("widened");
    raw().prepare("UPDATE mcp_tokens SET scope = 'write' WHERE id = ?").run(record.id);
    expect((await call(`Bearer ${token}`, listTools)).status).toBe(401);
  });

  it("does not accept the browser session in place of a token", async () => {
    const response = await call(null, listTools, { cookie: "pennyloom_session=v1.a.b", origin: "http://localhost:3000" });
    expect(response.status).toBe(401);
  });

  it("offers no tool that writes, and refuses unknown tool names", async () => {
    const { token } = tokens.createToken("tools");
    const listed = (await (await call(`Bearer ${token}`, listTools)).json()) as { result: { tools: { name: string }[] } };
    const names = listed.result.tools.map((tool) => tool.name);
    expect(names.join(" ")).not.toMatch(/approve|delete|write|confirm|insert|update|create|set_|import|restore|token/i);

    const before = raw().prepare("SELECT count(*) AS n FROM rules").get();
    for (const name of ["approve_rule", "create_token", "update_settings", "../tokens"]) {
      const response = await call(`Bearer ${token}`, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name, arguments: { id: "x" } },
      });
      const text = JSON.stringify(await response.json());
      expect(text, name).toMatch(/error|not found|unknown/i);
    }
    expect(raw().prepare("SELECT count(*) AS n FROM rules").get()).toEqual(before);
  });

  it("stores the token only as a hash and never writes arguments to the audit log", async () => {
    const { token } = tokens.createToken("audit");
    await call(`Bearer ${token}`, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "search_transactions", arguments: { query: "SYNTHETIC-SECRET-MARKER" } },
    });
    const dump = JSON.stringify(raw().prepare("SELECT * FROM mcp_audit").all()) + JSON.stringify(raw().prepare("SELECT * FROM mcp_tokens").all());
    expect(dump).not.toContain(token);
    expect(dump).not.toContain("SYNTHETIC-SECRET-MARKER");
  });
});

describe("P7 MCP abuse without a token (fixed in this review)", () => {
  it("rate limits failed calls and stops logging them past the limit", async () => {
    const before = auditCount("token_id IS NULL");
    const statuses: number[] = [];
    for (let i = 0; i < tokens.UNAUTHENTICATED_PER_MINUTE + 10; i += 1) {
      statuses.push((await call(`Bearer plmcp_guess_${i}`, listTools)).status);
    }
    expect(statuses.filter((status) => status === 401)).toHaveLength(tokens.UNAUTHENTICATED_PER_MINUTE);
    expect(statuses.filter((status) => status === 429)).toHaveLength(10);
    expect(auditCount("token_id IS NULL") - before).toBe(tokens.UNAUTHENTICATED_PER_MINUTE);

    // a client with a real token is not affected by the flood
    const { token } = tokens.createToken("during flood");
    expect((await call(`Bearer ${token}`, listTools)).status).toBe(200);
  });

  it("never prunes token entries from the audit log to make room for failed calls", () => {
    const { record } = tokens.createToken("keep my trail");
    tokens.recordAudit({ tokenId: record.id, method: "tools/list", tool: null, status: 200 });
    const kept = auditCount(`token_id = '${record.id}'`);
    vi.spyOn(Math, "random").mockReturnValue(0); // prune on every insert
    for (let i = 0; i < tokens.AUDIT_KEEP_UNAUTHENTICATED + 50; i += 1) {
      tokens.recordAudit({ tokenId: null, method: null, tool: null, status: 401 });
    }
    expect(auditCount(`token_id = '${record.id}'`)).toBe(kept);
    expect(auditCount("token_id IS NULL")).toBe(tokens.AUDIT_KEEP_UNAUTHENTICATED);
  });

  it("caps a chunked request body without Content-Length while it streams (fixed in this review)", async () => {
    const { token } = tokens.createToken("big body");
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(100_000).fill(0x20));
        if (pulled > 200) controller.close();
      },
    });
    const response = await route.POST(
      new Request("http://localhost:3000/api/mcp", {
        method: "POST",
        headers: { ...HEADERS, authorization: `Bearer ${token}` },
        body: stream,
        duplex: "half",
      } as RequestInit),
    );
    expect(response.status).toBe(413);
    expect(pulled).toBeLessThan(30);
  });

  it("refuses a declared oversized body before reading it", async () => {
    const { token } = tokens.createToken("declared");
    const response = await call(`Bearer ${token}`, listTools, { "content-length": "5000000" });
    expect(response.status).toBe(413);
  });

  it("answers GET and DELETE with 405", async () => {
    expect((await route.GET()).status).toBe(405);
    expect((await route.DELETE()).status).toBe(405);
  });
});
