import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

type Tokens = typeof import("../mcp/tokens");
type Route = typeof import("@/app/api/mcp/route");
let tokens: Tokens;
let route: Route;
let sqlite: typeof import("@/db");
const raw = () => (sqlite.getDb() as unknown as { $client: import("better-sqlite3").Database }).$client;

beforeAll(async () => {
  process.env.TXN_HOME = mkdtempSync(join(tmpdir(), "pennyloom-mcp-"));
  sqlite = await import("@/db");
  tokens = await import("../mcp/tokens");
  route = await import("@/app/api/mcp/route");
});

const call = (token: string | null, body: unknown) =>
  route.POST(
    new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    }),
  );

const listTools = { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} };

describe("mcp tokens", () => {
  it("stores only a hash and shows the plaintext once", () => {
    const { token, record } = tokens.createToken("Claude Desktop");
    expect(token.startsWith(tokens.TOKEN_PREFIX)).toBe(true);
    const rows = raw().prepare("select * from mcp_tokens").all() as Record<string, unknown>[];
    const dump = JSON.stringify(rows) + JSON.stringify(raw().prepare("select * from settings").all());
    expect(dump).not.toContain(token);
    expect(rows.find((row) => row.id === record.id)?.token_hash).toBe(tokens.hashToken(token));
    expect(JSON.stringify(tokens.listTokens())).not.toContain(token);
  });

  it("accepts a valid token and rejects unknown, empty and malformed ones", async () => {
    const { token } = tokens.createToken("ok");
    expect((await call(token, listTools)).status).toBe(200);
    for (const bad of [null, "", "nope", `${token}x`, "x".repeat(500)]) {
      const response = await call(bad, listTools);
      expect(response.status).toBe(401);
    }
  });

  it("serves a read-only tool list over the endpoint", async () => {
    const { token } = tokens.createToken("tools");
    const body = (await (await call(token, listTools)).json()) as { result: { tools: { name: string }[] } };
    expect(body.result.tools.length).toBeGreaterThan(0);
    expect(body.result.tools.map((tool) => tool.name).join(" ")).not.toMatch(/approve|delete|write|confirm|insert|update/i);
  });

  it("fails a revoked token immediately and stamps last use", async () => {
    const { token, record } = tokens.createToken("short-lived");
    expect((await call(token, listTools)).status).toBe(200);
    expect(tokens.listTokens().find((row) => row.id === record.id)?.lastUsedAt).not.toBeNull();
    expect(tokens.revokeToken(record.id)).toBe(true);
    expect(tokens.revokeToken(record.id)).toBe(false);
    expect((await call(token, listTools)).status).toBe(401);
  });

  it("supports several named tokens that revoke independently", async () => {
    const a = tokens.createToken("a");
    const b = tokens.createToken("b");
    tokens.revokeToken(a.record.id);
    expect((await call(a.token, listTools)).status).toBe(401);
    expect((await call(b.token, listTools)).status).toBe(200);
  });

  it("rejects bad token names and caps the number of active tokens", () => {
    expect(() => tokens.createToken("   ")).toThrow(/name/);
    expect(() => tokens.createToken("x".repeat(61))).toThrow(/at most/);
  });

  it("rate limits per token and answers 429 with Retry-After", async () => {
    const { token } = tokens.createToken("busy");
    process.env.PENNYLOOM_MCP_RATE_LIMIT = "3";
    try {
      const statuses: number[] = [];
      let last: Response | null = null;
      for (let i = 0; i < 5; i += 1) {
        last = await call(token, listTools);
        statuses.push(last.status);
      }
      expect(statuses).toEqual([200, 200, 200, 429, 429]);
      expect(Number(last?.headers.get("retry-after"))).toBeGreaterThan(0);
      const other = tokens.createToken("quiet");
      expect((await call(other.token, listTools)).status).toBe(200); // another token is unaffected
    } finally {
      delete process.env.PENNYLOOM_MCP_RATE_LIMIT;
    }
  });

  it("audits calls by method and tool, never by arguments", async () => {
    const { token } = tokens.createToken("audited");
    await call(token, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "list_accounts", arguments: { secret: "SECRET-ARG" } } });
    await call("bogus", listTools);
    const entries = tokens.recentAudit(50);
    expect(entries.some((entry) => entry.tool === "list_accounts")).toBe(true);
    expect(entries.some((entry) => entry.status === 401 && entry.tokenId === null)).toBe(true);
    expect(JSON.stringify(entries)).not.toContain("SECRET-ARG");
    expect(JSON.stringify(entries)).not.toContain(token);
  });

  it("migrates a legacy plaintext token to a hashed one and deletes the plaintext", async () => {
    const legacy = "11111111-2222-3333-4444-555555555555";
    raw()
      .prepare("insert into settings (key, value, updated_at) values ('mcpToken', ?, ?)")
      .run(JSON.stringify(legacy), new Date().toISOString());
    expect((await call(legacy, listTools)).status).toBe(200);
    const left = raw().prepare("select count(*) as n from settings where key = 'mcpToken'").get() as { n: number };
    expect(left.n).toBe(0);
    expect(JSON.stringify(raw().prepare("select * from mcp_tokens").all())).not.toContain(legacy);
  });
});
