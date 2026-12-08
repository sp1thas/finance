import { eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { jsonRequest, mockOpenRouter, readBody, routeParams, useTempHome, userPayload } from "./helpers";

/** Every mutating and reading API route outside the import flow, against a seeded temp ledger. */
type Mods = {
  db: ReturnType<typeof import("@/db").getDb>;
  schema: typeof import("@/db/schema");
  categoriesApi: typeof import("@/lib/server/categories");
  categories: typeof import("@/app/api/categories/route");
  context: typeof import("@/app/api/context/route");
  settings: typeof import("@/app/api/settings/route");
  models: typeof import("@/app/api/models/route");
  tokens: typeof import("@/app/api/mcp/tokens/route");
  tokenById: typeof import("@/app/api/mcp/tokens/[id]/route");
  rules: typeof import("@/app/api/rules/route");
  ruleById: typeof import("@/app/api/rules/[id]/route");
  ruleTest: typeof import("@/app/api/rules/test/route");
  ruleDuplicates: typeof import("@/app/api/rules/duplicates/route");
  ruleCompile: typeof import("@/app/api/rules/compile/route");
  ruleImprove: typeof import("@/app/api/rules/improve/route");
  ruleProposeRoute: typeof import("@/app/api/rules/propose/route");
  suggest: typeof import("@/app/api/suggest/route");
  transactionById: typeof import("@/app/api/transactions/[id]/route");
  bulk: typeof import("@/app/api/transactions/bulk/route");
  transfers: typeof import("@/app/api/transfers/route");
  transferById: typeof import("@/app/api/transfers/[id]/route");
  transfersAuto: typeof import("@/app/api/transfers/auto/route");
  transfersDismiss: typeof import("@/app/api/transfers/dismiss/route");
};
let m: Mods;
let leaves: string[];
let groceries: string;
let cafes: string;

beforeAll(async () => {
  useTempHome("api-ledger");
  delete process.env.OPENROUTER_API_KEY;
  m = {
    db: (await import("@/db")).getDb(),
    schema: await import("@/db/schema"),
    categoriesApi: await import("@/lib/server/categories"),
    categories: await import("@/app/api/categories/route"),
    context: await import("@/app/api/context/route"),
    settings: await import("@/app/api/settings/route"),
    models: await import("@/app/api/models/route"),
    tokens: await import("@/app/api/mcp/tokens/route"),
    tokenById: await import("@/app/api/mcp/tokens/[id]/route"),
    rules: await import("@/app/api/rules/route"),
    ruleById: await import("@/app/api/rules/[id]/route"),
    ruleTest: await import("@/app/api/rules/test/route"),
    ruleDuplicates: await import("@/app/api/rules/duplicates/route"),
    ruleCompile: await import("@/app/api/rules/compile/route"),
    ruleImprove: await import("@/app/api/rules/improve/route"),
    ruleProposeRoute: await import("@/app/api/rules/propose/route"),
    suggest: await import("@/app/api/suggest/route"),
    transactionById: await import("@/app/api/transactions/[id]/route"),
    bulk: await import("@/app/api/transactions/bulk/route"),
    transfers: await import("@/app/api/transfers/route"),
    transferById: await import("@/app/api/transfers/[id]/route"),
    transfersAuto: await import("@/app/api/transfers/auto/route"),
    transfersDismiss: await import("@/app/api/transfers/dismiss/route"),
  };
  leaves = m.categoriesApi.terminalCategories().map((category) => category.path);
  groceries = leaves.find((path) => path.startsWith("Expenses:Food")) ?? leaves[0];
  cafes = leaves.find((path) => path.startsWith("Expenses:Restaurants")) ?? leaves[1];

  const now = new Date().toISOString();
  for (const [id, type] of [["checking", "checking"], ["savings", "savings"]]) {
    m.db.insert(m.schema.accounts).values({ id, org: "Example Bank", person: "Demo Person", type, currency: "EUR", createdAt: now }).run();
  }
  const rows: [string, string, string, number, string][] = [
    ["g1", "checking", "2026-01-02", -2340, "CARD PAYMENT CORNER GROCER"],
    ["g2", "checking", "2026-01-09", -1810, "CARD PAYMENT CORNER GROCER"],
    ["c1", "checking", "2026-01-03", -450, "CARD PAYMENT SAMPLE CAFE"],
    ["c2", "checking", "2026-01-10", -380, "CARD PAYMENT SAMPLE CAFE"],
    ["out", "checking", "2026-01-06", -20000, "TRANSFER TO SAVINGS 0000"],
    ["in", "savings", "2026-01-06", 20000, "TRANSFER FROM CHECKING 0000"],
    ["out2", "checking", "2026-01-15", -5000, "PAYMENT 77"],
    ["in2", "savings", "2026-01-18", 5000, "DEPOSIT 77"],
  ];
  rows.forEach(([id, accountId, postedAt, amountCents, description], index) => {
    m.db.insert(m.schema.transactions)
      .values({
        id,
        accountId,
        fingerprint: `fp-${id}`,
        similarityKey: `sk-${index}`,
        postedAt,
        amountCents,
        currency: "EUR",
        description,
        counterparty: description,
        status: "uncategorized",
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.OPENROUTER_API_KEY;
});

const tx = (id: string) => m.db.select().from(m.schema.transactions).where(eq(m.schema.transactions.id, id)).get();
const tradeMatcher = (value: string) => ({ all: [{ field: "description", op: "contains", value }], any: [] });

describe("categories", () => {
  it("adds a leaf under a class only", async () => {
    const klass = m.categoriesApi.loadCategories().find((row) => row.depth === 3)!;
    const created = await m.categories.POST(jsonRequest("POST", "/api/categories", { parentPath: klass.path, name: "Test Leaf" }));
    expect(created.status).toBe(201);
    const body = await readBody<{ category: { path: string; isSeed: boolean; depth: number } }>(created);
    expect(body.category).toMatchObject({ isSeed: false, depth: 4 });
    expect(body.category.path.startsWith(`${klass.path}:`)).toBe(true);
    expect((await m.categories.POST(jsonRequest("POST", "/api/categories", { parentPath: klass.path, name: "Test Leaf" }))).status).toBe(409);
    expect((await m.categories.POST(jsonRequest("POST", "/api/categories", { parentPath: body.category.path, name: "Deeper" }))).status).toBe(422);
    expect((await m.categories.POST(jsonRequest("POST", "/api/categories", { parentPath: "Nope:Nope", name: "Name" }))).status).toBe(404);
    expect((await m.categories.POST(jsonRequest("POST", "/api/categories", { parentPath: klass.path, name: "!!" }))).status).toBe(422);
    expect((await m.categories.POST(jsonRequest("POST", "/api/categories", { parentPath: klass.path, name: "x" }))).status).toBe(422);
  });
});

describe("context", () => {
  it("saves household and person facts, ignoring undefined fields", async () => {
    const household = await m.context.PATCH(
      jsonRequest("PATCH", "/api/context", { scope: "household", patch: { name: "Demo Household", householdSize: 2, goals: [{ label: "Holiday", targetCents: 100000 }] } }),
    );
    expect((await readBody<{ household: { name: string; goals: string } }>(household)).household).toMatchObject({ name: "Demo Household" });
    const cleared = await m.context.PATCH(jsonRequest("PATCH", "/api/context", { scope: "household", patch: { goals: null } }));
    expect((await readBody<{ household: { name: string; goals: string | null } }>(cleared)).household).toMatchObject({ name: "Demo Household", goals: null });
    const person = await m.context.PATCH(jsonRequest("PATCH", "/api/context", { scope: "person", person: "Demo Person", patch: { jobTitle: "Tester" } }));
    expect((await readBody<{ person: { jobTitle: string } }>(person)).person.jobTitle).toBe("Tester");
    expect((await m.context.PATCH(jsonRequest("PATCH", "/api/context", { scope: "person", person: "Demo Person", patch: { birthDate: "01/01/1990" } }))).status).toBe(422);
    expect((await m.context.PATCH(jsonRequest("PATCH", "/api/context", { scope: "planet", patch: {} }))).status).toBe(422);
  });

  it("upserts and deletes budget caps for known categories only", async () => {
    const put = await m.context.PUT(jsonRequest("PUT", "/api/context", { categoryPath: groceries, monthlyCents: 40000 }));
    expect((await readBody<{ budget: { monthlyCents: number } }>(put)).budget.monthlyCents).toBe(40000);
    expect((await m.context.PUT(jsonRequest("PUT", "/api/context", { categoryPath: "Expenses:Nope", monthlyCents: 1 }))).status).toBe(422);
    expect((await m.context.PUT(jsonRequest("PUT", "/api/context", { categoryPath: groceries, monthlyCents: -1 }))).status).toBe(422);
    expect((await m.context.DELETE(jsonRequest("DELETE", "/api/context", { categoryPath: groceries }))).status).toBe(200);
    expect((await m.context.DELETE(jsonRequest("DELETE", "/api/context", { categoryPath: groceries }))).status).toBe(404);
  });
});

describe("settings", () => {
  it("never returns the API key and merges model choices", async () => {
    const patched = await m.settings.PATCH(jsonRequest("PATCH", "/api/settings", { apiKey: "  sk-secret  ", models: { rule: "test/rule-model" }, reviewBatchSize: 10 }));
    const body = await readBody<{ settings: { apiKey: string; models: Record<string, string>; reviewBatchSize: number } }>(patched);
    expect(body.settings.apiKey).toBe("configured");
    expect(body.settings.models.rule).toBe("test/rule-model");
    expect(body.settings.models.parser).toBeTruthy();
    const read = await readBody<{ settings: { apiKey: string }; envKeyPresent: boolean; tasks: string[] }>(await m.settings.GET());
    expect(JSON.stringify(read)).not.toContain("sk-secret");
    expect(read.tasks).toEqual(["parser", "categorize", "rule"]);
    expect((await m.settings.PATCH(jsonRequest("PATCH", "/api/settings", { autoAcceptThreshold: 2 }))).status).toBe(422);
    expect((await m.settings.PATCH(jsonRequest("PATCH", "/api/settings", { reviewBatchSize: 40, apiKey: "" }))).status).toBe(200);
    expect((await readBody<{ settings: { apiKey: string } }>(await m.settings.GET())).settings.apiKey).toBe("");
  });
});

describe("models", () => {
  it("lists models, and degrades to an empty list when OpenRouter is down", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [{ id: "x/y", name: "XY" }] }))));
    expect((await readBody<{ models: { id: string }[] }>(await m.models.GET())).models.map((model) => model.id)).toEqual(["x/y"]);
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    const down = await readBody<{ models: unknown[]; error: string }>(await m.models.GET());
    expect(down).toEqual({ models: [], error: "offline" });
  });
});

describe("mcp token routes", () => {
  it("creates a named token once and revokes it", async () => {
    const created = await m.tokens.POST(jsonRequest("POST", "/api/mcp/tokens", { name: "Laptop" }));
    expect(created.status).toBe(201);
    const body = await readBody<{ token: string; record: { id: string; name: string } }>(created);
    expect(body.token.startsWith("plmcp_")).toBe(true);
    expect(body.record.name).toBe("Laptop");
    expect((await m.tokens.POST(jsonRequest("POST", "/api/mcp/tokens", { name: 42 }))).status).toBe(400);
    expect((await m.tokenById.DELETE(jsonRequest("DELETE", "/api/mcp/tokens/x"), routeParams({ id: body.record.id }))).status).toBe(200);
    expect((await m.tokenById.DELETE(jsonRequest("DELETE", "/api/mcp/tokens/x"), routeParams({ id: body.record.id }))).status).toBe(404);
  });
});

describe("rules", () => {
  let ruleId = "";

  it("creates a proposed rule by default and validates the category and matcher", async () => {
    const created = await m.rules.POST(jsonRequest("POST", "/api/rules", { promptText: "Corner grocer is groceries", matcher: tradeMatcher("corner grocer"), categoryPath: groceries }));
    expect(created.status).toBe(201);
    const body = await readBody<{ rule: { id: string; status: string }; applied: number }>(created);
    expect(body).toMatchObject({ rule: { status: "proposed" }, applied: 0 });
    ruleId = body.rule.id;
    expect(tx("g1")?.status).toBe("uncategorized"); // a proposed rule never touches the ledger
    expect((await m.rules.POST(jsonRequest("POST", "/api/rules", { promptText: "Bad category", matcher: tradeMatcher("x"), categoryPath: "Expenses:Nope" }))).status).toBe(422);
    expect((await m.rules.POST(jsonRequest("POST", "/api/rules", { promptText: "No conditions", matcher: { all: [], any: [] }, categoryPath: groceries }))).status).toBe(422);
    const listed = await readBody<{ rules: { id: string }[] }>(await m.rules.GET());
    expect(listed.rules.map((rule) => rule.id)).toContain(ruleId);
  });

  it("tests a matcher against history", async () => {
    const response = await m.ruleTest.POST(jsonRequest("POST", "/api/rules/test", { matcher: tradeMatcher("sample cafe"), categoryPath: cafes }));
    expect((await readBody<{ test: { matched: number; conflicts: number } }>(response)).test).toMatchObject({ matched: 2, conflicts: 0 });
    expect((await m.ruleTest.POST(jsonRequest("POST", "/api/rules/test", { matcher: tradeMatcher("x"), limit: 1 }))).status).toBe(422);
  });

  it("applies an approved rule to existing rows when asked, skipping transfer legs", async () => {
    const created = await m.rules.POST(
      jsonRequest("POST", "/api/rules", { promptText: "Cafe is cafes", matcher: tradeMatcher("sample cafe"), categoryPath: cafes, status: "approved", applyToExisting: true }),
    );
    const body = await readBody<{ rule: { id: string }; applied: number }>(created);
    expect(body.applied).toBe(2);
    expect(tx("c1")).toMatchObject({ status: "approved", source: "rule", categoryPath: cafes, ruleId: body.rule.id });
    const stored = m.db.select().from(m.schema.rules).where(eq(m.schema.rules.id, body.rule.id)).get()!;
    expect(stored.hitCount).toBe(2);
  });

  it("updates and deletes a rule", async () => {
    const patched = await m.ruleById.PATCH(jsonRequest("PATCH", `/api/rules/${ruleId}`, { status: "disabled", priority: 5 }), routeParams({ id: ruleId }));
    expect((await readBody<{ rule: { status: string; priority: number } }>(patched)).rule).toMatchObject({ status: "disabled", priority: 5 });
    expect((await m.ruleById.PATCH(jsonRequest("PATCH", "/api/rules/x", { categoryPath: "Expenses:Nope" }), routeParams({ id: ruleId }))).status).toBe(404);
    expect((await m.ruleById.PATCH(jsonRequest("PATCH", "/api/rules/x", { status: "approved" }), routeParams({ id: "missing" }))).status).toBe(404);
    expect((await m.ruleById.PATCH(jsonRequest("PATCH", "/api/rules/x", { status: "live" }), routeParams({ id: ruleId }))).status).toBe(422);
    expect((await m.ruleById.DELETE(jsonRequest("DELETE", "/api/rules/x"), routeParams({ id: ruleId }))).status).toBe(200);
    expect((await m.ruleById.DELETE(jsonRequest("DELETE", "/api/rules/x"), routeParams({ id: ruleId }))).status).toBe(404);
  });

  it("finds duplicate and shadowed rules", async () => {
    for (let i = 0; i < 2; i += 1) {
      await m.rules.POST(jsonRequest("POST", "/api/rules", { promptText: "Grocer twice", matcher: tradeMatcher("corner grocer"), categoryPath: groceries }));
    }
    const body = await readBody<{ findings: unknown[]; scanned: number }>(await m.ruleDuplicates.GET());
    expect(body.scanned).toBeGreaterThanOrEqual(3);
    expect(body.findings.length).toBeGreaterThan(0);
  });

  it("compiles a plain-language rule with a mocked model, constrained to known categories", async () => {
    process.env.OPENROUTER_API_KEY = "test-key";
    const { calls } = mockOpenRouter(() => ({ promptText: "Corner grocer is groceries", matcher: tradeMatcher("corner grocer"), categoryPath: groceries }));
    const response = await m.ruleCompile.POST(jsonRequest("POST", "/api/rules/compile", { instruction: "corner grocer is groceries" }));
    const body = await readBody<{ draft: { summary: string; categoryPath: string }; test: { matched: number } }>(response);
    expect(body.draft).toMatchObject({ categoryPath: groceries, summary: 'description contains "corner grocer"' });
    expect(body.test.matched).toBe(2);
    expect((userPayload(calls[0]).allowedCategoryPaths as string[]).length).toBe(leaves.length);

    mockOpenRouter(() => ({ promptText: "Invented category", matcher: tradeMatcher("x"), categoryPath: "Expenses:Made-up" }));
    expect((await m.ruleCompile.POST(jsonRequest("POST", "/api/rules/compile", { instruction: "make one up" }))).status).toBe(422);
    expect((await m.ruleCompile.POST(jsonRequest("POST", "/api/rules/compile", { instruction: "x" }))).status).toBe(422);
  });

  it("improves a rule prompt with a mocked model", async () => {
    process.env.OPENROUTER_API_KEY = "test-key";
    mockOpenRouter(() => ({ prompt: "Anything from CORNER GROCER goes to groceries.", notes: [] }));
    const response = await m.ruleImprove.POST(jsonRequest("POST", "/api/rules/improve", { prompt: "grocer stuff" }));
    expect(await readBody(response)).toEqual({ prompt: "Anything from CORNER GROCER goes to groceries.", notes: [], model: "test/model" });
    delete process.env.OPENROUTER_API_KEY;
    expect((await m.ruleImprove.POST(jsonRequest("POST", "/api/rules/improve", { prompt: "grocer stuff" }))).status).toBe(412);
  });

  it("proposes a rule locally, by AI, and falls back to local when the AI fails", async () => {
    const local = await readBody<{ proposal: { source: string }; test: { matched: number; total: number }; examples: number }>(
      await m.ruleProposeRoute.POST(jsonRequest("POST", "/api/rules/propose", { transactionId: "g1", categoryPath: groceries })),
    );
    expect(local).toMatchObject({ proposal: { source: "local" }, examples: 1 });
    expect(local.test.total).toBeGreaterThan(0);

    process.env.OPENROUTER_API_KEY = "test-key";
    mockOpenRouter(() => ({ promptText: "Grocer is groceries", matcher: tradeMatcher("grocer") }));
    const ai = await readBody<{ proposal: { source: string }; warning: string | null }>(
      await m.ruleProposeRoute.POST(jsonRequest("POST", "/api/rules/propose", { ids: ["g1", "g2"], categoryPath: groceries, mode: "ai" })),
    );
    expect(ai).toMatchObject({ proposal: { source: "ai" }, warning: null });

    mockOpenRouter(() => new Response("down", { status: 503 }));
    const fallback = await readBody<{ proposal: { source: string }; warning: string }>(
      await m.ruleProposeRoute.POST(jsonRequest("POST", "/api/rules/propose", { ids: ["g1"], categoryPath: groceries, mode: "ai" })),
    );
    expect(fallback.proposal.source).toBe("local");
    expect(fallback.warning).toMatch(/down/);

    expect((await m.ruleProposeRoute.POST(jsonRequest("POST", "/api/rules/propose", { categoryPath: groceries }))).status).toBe(400);
    expect((await m.ruleProposeRoute.POST(jsonRequest("POST", "/api/rules/propose", { ids: ["missing"], categoryPath: groceries }))).status).toBe(404);
  });
});

describe("suggest", () => {
  it("runs approved rules first, then asks the model only about the rest", async () => {
    process.env.OPENROUTER_API_KEY = "test-key";
    m.db.insert(m.schema.rules)
      .values({
        id: "r-grocer",
        promptText: "Grocer is groceries",
        matcher: JSON.stringify(tradeMatcher("corner grocer")),
        categoryPath: groceries,
        status: "approved",
        provenance: "user",
        priority: 10,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
      .run();
    const { calls } = mockOpenRouter((body) => {
      const sent = userPayload(body) as { transactions: { index: number; description: string }[] };
      return {
        suggestions: sent.transactions.map((row) => ({ index: row.index, categoryPath: row.description.includes("PAYMENT 77") ? "Expenses:Invented" : groceries, confidence: 0.95, reason: "test" })),
      };
    });
    const response = await m.suggest.POST(jsonRequest("POST", "/api/suggest", { ids: ["g1", "g2", "out2", "in2"] }));
    const body = await readBody<{ ruleMatched: number; applied: number; autoApproved: number; failures: string[] }>(response);
    expect(body).toMatchObject({ ruleMatched: 2, applied: 1, autoApproved: 0, failures: [] });
    expect(tx("g1")).toMatchObject({ status: "approved", source: "rule", ruleId: "r-grocer" });
    expect(tx("out2")?.status).toBe("uncategorized"); // invented category ignored
    expect(tx("in2")).toMatchObject({ status: "suggested", source: "ai" });
    const sent = userPayload(calls[0]) as { transactions: { description: string }[] };
    expect(sent.transactions.map((row) => row.description).sort()).toEqual(["DEPOSIT 77", "PAYMENT 77"]);
    expect(m.db.select().from(m.schema.rules).where(eq(m.schema.rules.id, "r-grocer")).get()!.hitCount).toBe(2);
  });

  it("reports model failures without failing the request, and 409 when nothing is left", async () => {
    process.env.OPENROUTER_API_KEY = "test-key";
    mockOpenRouter(() => new Response(JSON.stringify({ error: { message: "rate limited" } }), { status: 429 }));
    const body = await readBody<{ failures: string[]; applied: number }>(await m.suggest.POST(jsonRequest("POST", "/api/suggest", { ids: ["out2"] })));
    expect(body.applied).toBe(0);
    expect(body.failures[0]).toMatch(/rate limited/);
    expect((await m.suggest.POST(jsonRequest("POST", "/api/suggest", { ids: ["g1"] }))).status).toBe(409);
  });
});

describe("transactions", () => {
  it("categorises one row by hand and offers a rule", async () => {
    const response = await m.transactionById.PATCH(jsonRequest("PATCH", "/api/transactions/c2", { categoryPath: groceries }), routeParams({ id: "c2" }));
    const body = await readBody<{ transaction: { status: string; source: string }; proposal: { source: string } | null }>(response);
    expect(body.transaction).toMatchObject({ status: "approved", source: "manual" });
    expect(body.proposal?.source).toBe("local");
    expect((await m.transactionById.PATCH(jsonRequest("PATCH", "/api/transactions/c2", { categoryPath: "Expenses:Nope" }), routeParams({ id: "c2" }))).status).toBe(422);
    expect((await m.transactionById.PATCH(jsonRequest("PATCH", "/api/transactions/x", { notes: "x" }), routeParams({ id: "missing" }))).status).toBe(404);
  });

  it("clears a category, updates notes and status", async () => {
    const cleared = await m.transactionById.PATCH(jsonRequest("PATCH", "/api/transactions/c2", { categoryPath: null, notes: "checked" }), routeParams({ id: "c2" }));
    expect((await readBody<{ transaction: { status: string; categoryPath: string | null; notes: string } }>(cleared)).transaction).toMatchObject({
      status: "uncategorized",
      categoryPath: null,
      notes: "checked",
    });
    const excluded = await m.transactionById.PATCH(jsonRequest("PATCH", "/api/transactions/c2", { status: "excluded" }), routeParams({ id: "c2" }));
    expect((await readBody<{ transaction: { status: string } }>(excluded)).transaction.status).toBe("excluded");
    expect((await m.transactionById.PATCH(jsonRequest("PATCH", "/api/transactions/c2", { status: "gone" }), routeParams({ id: "c2" }))).status).toBe(422);
  });

  it("bulk approves, resets and categorises with a cluster rule proposal", async () => {
    const approve = await readBody<{ updated: number }>(await m.bulk.POST(jsonRequest("POST", "/api/transactions/bulk", { ids: ["c1"], action: "approve" })));
    expect(approve.updated).toBe(1);
    const reset = await readBody<{ updated: number }>(await m.bulk.POST(jsonRequest("POST", "/api/transactions/bulk", { ids: ["c1", "c2"], action: "reset" })));
    expect(reset.updated).toBe(2);
    expect(tx("c1")).toMatchObject({ status: "uncategorized", categoryPath: null, ruleId: null });
    const categorised = await readBody<{ updated: number; proposal: { matcher: { all: { field: string }[] } } }>(
      await m.bulk.POST(jsonRequest("POST", "/api/transactions/bulk", { ids: ["c1", "c2", "missing"], action: "categorize", categoryPath: cafes })),
    );
    expect(categorised.updated).toBe(2);
    expect(categorised.proposal.matcher.all[0].field).toBe("vendor");
    const noRule = await readBody<{ proposal: unknown }>(
      await m.bulk.POST(jsonRequest("POST", "/api/transactions/bulk", { ids: ["c1"], action: "categorize", categoryPath: cafes, makeRule: false })),
    );
    expect(noRule.proposal).toBeNull();
    expect((await m.bulk.POST(jsonRequest("POST", "/api/transactions/bulk", { ids: ["c1"], action: "categorize" }))).status).toBe(400);
    expect((await m.bulk.POST(jsonRequest("POST", "/api/transactions/bulk", { ids: [], action: "approve" }))).status).toBe(422);
  });
});

describe("transfers", () => {
  it("auto-confirms only confident pairs", async () => {
    const body = await readBody<{ confirmed: number; attempted: number }>(await m.transfersAuto.POST());
    expect(body).toMatchObject({ confirmed: 1, attempted: 1 });
    expect(tx("out")?.transferId).toBeTruthy();
    expect(tx("out")?.transferId).toBe(tx("in")?.transferId);
    expect(tx("out2")?.transferId).toBeNull(); // no transfer wording and three days apart: left for the owner
  });

  it("validates a manual pair, confirms it, and unlinks it", async () => {
    expect((await m.transfers.POST(jsonRequest("POST", "/api/transfers", { debitId: "out2", creditId: "out2" }))).status).toBe(422);
    expect((await m.transfers.POST(jsonRequest("POST", "/api/transfers", { debitId: "in2", creditId: "out2" }))).status).toBe(422);
    expect((await m.transfers.POST(jsonRequest("POST", "/api/transfers", { debitId: "out", creditId: "in2" }))).status).toBe(422);
    expect((await m.transfers.POST(jsonRequest("POST", "/api/transfers", { debitId: "missing", creditId: "in2" }))).status).toBe(422);
    const created = await m.transfers.POST(jsonRequest("POST", "/api/transfers", { debitId: "out2", creditId: "in2", method: "manual" }));
    expect(created.status).toBe(201);
    const { transferId } = await readBody<{ transferId: string }>(created);
    expect(tx("out2")).toMatchObject({ transferId, status: "approved" });
    expect(tx("out2")?.categoryPath?.startsWith("Equity:Internal-transfer")).toBe(true);

    expect((await m.transfersDismiss.POST(jsonRequest("POST", "/api/transfers/dismiss", { debitId: "out2", creditId: "in2" }))).status).toBe(409);
    expect((await m.transferById.DELETE(jsonRequest("DELETE", "/api/transfers/x"), routeParams({ id: transferId }))).status).toBe(200);
    expect(tx("out2")).toMatchObject({ transferId: null, status: "uncategorized" });
    expect((await m.transferById.DELETE(jsonRequest("DELETE", "/api/transfers/x"), routeParams({ id: transferId }))).status).toBe(404);
  });

  it("dismisses a suggested pair", async () => {
    const response = await m.transfersDismiss.POST(jsonRequest("POST", "/api/transfers/dismiss", { debitId: "out2", creditId: "in2" }));
    expect(await readBody(response)).toEqual({ dismissed: true });
    expect((await m.transfersDismiss.POST(jsonRequest("POST", "/api/transfers/dismiss", { debitId: "", creditId: "in2" }))).status).toBe(422);
  });

  it("deletes a transaction and tombstones it", async () => {
    expect((await m.transactionById.DELETE(jsonRequest("DELETE", "/api/transactions/g2"), routeParams({ id: "g2" }))).status).toBe(200);
    expect(tx("g2")).toBeUndefined();
    expect(m.db.select().from(m.schema.deletedFingerprints).where(eq(m.schema.deletedFingerprints.fingerprint, "fp-g2")).get()).toBeTruthy();
    expect((await m.transactionById.DELETE(jsonRequest("DELETE", "/api/transactions/g2"), routeParams({ id: "g2" }))).status).toBe(404);
  });
});
