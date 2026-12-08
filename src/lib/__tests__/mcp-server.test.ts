import { beforeAll, describe, expect, it } from "vitest";
import { useTempHome } from "./helpers";

/** The read-only MCP surface through the real endpoint: every tool, resource and prompt. */
let route: typeof import("@/app/api/mcp/route");
let tokens: typeof import("@/lib/mcp/tokens");
let token = "";
let id = 0;

beforeAll(async () => {
  useTempHome("mcp-server");
  route = await import("@/app/api/mcp/route");
  tokens = await import("@/lib/mcp/tokens");
  const db = (await import("@/db")).getDb();
  const schema = await import("@/db/schema");
  const context = await import("@/lib/server/context");
  const paths = (await import("@/lib/server/categories")).terminalCategories().map((category) => category.path);
  const food = paths.find((path) => path.startsWith("Expenses:Food")) ?? paths[0];

  const now = new Date().toISOString();
  db.insert(schema.accounts).values({ id: "checking", org: "Example Bank", person: "Demo Person", type: "checking", currency: "EUR", createdAt: now }).run();
  db.insert(schema.accounts).values({ id: "savings", org: "Example Bank", person: "Demo Person", type: "savings", currency: "EUR", createdAt: now }).run();
  const rows: [string, string, string, number, string, string, string | null][] = [
    ["t1", "checking", "2026-01-02", -2340, "CARD PAYMENT CORNER GROCER", "approved", food],
    ["t2", "checking", "2026-01-09", -1810, "CARD PAYMENT CORNER GROCER", "uncategorized", null],
    ["t3", "checking", "2026-01-09", -1810, "CARD PAYMENT OTHER GROCER", "uncategorized", null],
    ["t4", "checking", "2026-01-25", 150000, "ACME PAYROLL", "uncategorized", null],
    ["t5", "checking", "2026-01-06", -20000, "TRANSFER TO SAVINGS", "uncategorized", null],
    ["t6", "savings", "2026-01-06", 20000, "TRANSFER FROM CHECKING", "uncategorized", null],
  ];
  rows.forEach(([txId, accountId, postedAt, amountCents, description, status, categoryPath], index) => {
    db.insert(schema.transactions)
      .values({
        id: txId,
        accountId,
        fingerprint: `fp-${txId}`,
        similarityKey: txId === "t3" ? "sk-1" : `sk-${index}`,
        postedAt,
        amountCents,
        currency: "EUR",
        description,
        vendor: description.includes("GROCER") ? "corner grocer" : null,
        categoryPath,
        status,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });
  context.saveHousehold({ name: "Demo Household", goals: JSON.stringify([{ label: "Holiday", targetCents: 100000 }]) });
  context.upsertBudget(food, 30000);
  token = tokens.createToken("tests").token;
});

async function rpc(method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  id += 1;
  const response = await route.POST(
    new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}`, ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    }),
  );
  return { status: response.status, body: (await response.json()) as { result?: Record<string, unknown>; error?: { message: string } } };
}

async function tool<T = Record<string, unknown>>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { body } = await rpc("tools/call", { name, arguments: args });
  const result = body.result as { content: { text: string }[]; isError?: boolean };
  if (result.isError) throw new Error(result.content[0].text);
  return JSON.parse(result.content[0].text) as T;
}

describe("mcp tools", () => {
  it("lists only read-only tools", async () => {
    const { body } = await rpc("tools/list");
    const names = (body.result!.tools as { name: string }[]).map((entry) => entry.name).sort();
    expect(names).toEqual([
      "budget_status",
      "find_duplicates",
      "get_context",
      "get_transaction",
      "get_uncategorised",
      "list_accounts",
      "list_categories",
      "list_rules",
      "list_transfers",
      "query_transactions",
      "summarize_spending",
    ]);
  });

  it("get_context returns the owner-authored household, people and budgets", async () => {
    const context = await tool<{ household: { name: string; goals: unknown[] }; people: { person: string }[]; budgets: unknown[] }>("get_context");
    expect(context.household).toMatchObject({ name: "Demo Household", goals: [{ label: "Holiday", targetCents: 100000 }] });
    expect(context.people.map((person) => person.person)).toEqual(["Demo Person"]);
    expect(context.budgets).toHaveLength(1);
  });

  it("list_accounts and list_categories", async () => {
    const accounts = await tool<{ id: string; label: string }[]>("list_accounts");
    expect(accounts.map((account) => account.id).sort()).toEqual(["checking", "savings"]);
    expect(accounts[0].label).toContain("Example Bank");
    const categories = await tool<{ terminalPaths: string[] }>("list_categories");
    expect(categories.terminalPaths.length).toBeGreaterThan(20);
  });

  it("query_transactions filters by status, text and account", async () => {
    expect((await tool<{ count: number }>("query_transactions")).count).toBe(6);
    const approved = await tool<{ transactions: { id: string; amount: number }[] }>("query_transactions", { status: "approved" });
    expect(approved.transactions).toEqual([expect.objectContaining({ id: "t1", amount: -23.4 })]);
    expect((await tool<{ count: number }>("query_transactions", { q: "payroll" })).count).toBe(1);
    expect((await tool<{ count: number }>("query_transactions", { accountId: "savings" })).count).toBe(1);
    expect((await tool<{ count: number }>("query_transactions", { limit: 2 })).count).toBe(2);
  });

  it("rejects invalid tool arguments without crashing", async () => {
    await expect(tool("query_transactions", { from: "02/01/2026" })).rejects.toThrow();
    await expect(tool("get_transaction", {})).rejects.toThrow();
  });

  it("summarize_spending aggregates a range", async () => {
    const summary = await tool<Record<string, unknown>>("summarize_spending", { from: "2026-01-01", to: "2026-01-31", granularity: "month" });
    expect(JSON.stringify(summary)).toMatch(/1500|150000/);
  });

  it("budget_status, get_uncategorised, find_duplicates, list_rules, list_transfers", async () => {
    const budgets = await tool<Record<string, unknown>>("budget_status", { month: "2026-01" });
    expect(JSON.stringify(budgets)).toContain("Expenses");
    const uncategorised = await tool<Record<string, unknown>>("get_uncategorised", { limit: 10 });
    expect(JSON.stringify(uncategorised)).toContain("CORNER GROCER");
    const duplicates = await tool<unknown>("find_duplicates", { limit: 5 });
    expect(JSON.stringify(duplicates)).toContain("OTHER GROCER");
    expect(await tool<unknown>("list_rules")).toBeDefined();
    const transfers = await tool<{ suggested: { out: { id: string }; in: { id: string } }[]; confirmed: unknown[] }>("list_transfers");
    expect(transfers.suggested).toEqual([expect.objectContaining({ out: expect.objectContaining({ id: "t5" }), in: expect.objectContaining({ id: "t6" }) })]);
    expect(transfers.confirmed).toEqual([]);
  });

  it("get_transaction returns detail or a not-found message", async () => {
    const detail = await tool<{ transaction: { id: string; account: string }; history: unknown[] }>("get_transaction", { id: "t1" });
    expect(detail.transaction).toMatchObject({ id: "t1", account: expect.stringContaining("Example Bank") });
    expect(await tool("get_transaction", { id: "missing" })).toEqual({ error: "Transaction not found" });
  });

  it("refuses to call a tool that does not exist", async () => {
    const { body } = await rpc("tools/call", { name: "approve_rule", arguments: {} });
    const failed = body.error !== undefined || (body.result as { isError?: boolean }).isError === true;
    expect(failed).toBe(true);
  });
});

describe("mcp resources and prompts", () => {
  it("serves context, taxonomy and accounts resources", async () => {
    const { body } = await rpc("resources/list");
    const uris = (body.result!.resources as { uri: string }[]).map((entry) => entry.uri).sort();
    expect(uris).toEqual(["ledger://accounts", "ledger://context", "ledger://taxonomy"]);
    for (const uri of uris) {
      const read = await rpc("resources/read", { uri });
      const contents = read.body.result!.contents as { text: string }[];
      expect(() => JSON.parse(contents[0].text)).not.toThrow();
    }
  });

  it("renders the analysis prompts", async () => {
    const { body } = await rpc("prompts/list");
    const names = (body.result!.prompts as { name: string }[]).map((entry) => entry.name).sort();
    expect(names).toEqual(["family_budget_check", "monthly_review", "rule_from_merchants"]);
    for (const [name, args] of [
      ["monthly_review", { month: "2026-01" }],
      ["family_budget_check", {}],
      ["rule_from_merchants", { merchant: "CORNER GROCER" }],
    ] as const) {
      const rendered = await rpc("prompts/get", { name, arguments: args });
      const messages = rendered.body.result!.messages as { content: { text: string } }[];
      expect(messages[0].content.text.length).toBeGreaterThan(20);
    }
  });
});

describe("mcp endpoint limits", () => {
  it("answers 405 to GET and DELETE", async () => {
    expect((await route.GET()).status).toBe(405);
    expect((await route.DELETE()).status).toBe(405);
  });

  it("refuses an oversized body by header or by length", async () => {
    expect((await rpc("tools/list", {}, { "content-length": "2000000" })).status).toBe(413);
    const big = await route.POST(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { pad: "x".repeat(1_000_001) } }),
      }),
    );
    expect(big.status).toBe(413);
  });

  it("accepts a lower-case bearer scheme and rejects other schemes", async () => {
    expect((await rpc("tools/list", {}, { authorization: `bearer ${token}` })).status).toBe(200);
    expect((await rpc("tools/list", {}, { authorization: `Basic ${token}` })).status).toBe(401);
  });

  it("caps active tokens at 25", () => {
    const created: string[] = [];
    expect(() => {
      for (let i = 0; i < 30; i += 1) created.push(tokens.createToken(`cap ${i}`).record.id);
    }).toThrow(/At most 25/);
    created.forEach((tokenId) => tokens.revokeToken(tokenId));
    expect(() => tokens.createToken("after revoking")).not.toThrow();
  });
});
