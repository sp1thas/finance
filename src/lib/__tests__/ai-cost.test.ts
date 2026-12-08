import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { estimatePrepared, estimateTokens, sumEstimates } from "@/lib/ai/estimate";
import { cachedPricing, catalogueFresh, costFromUsage, forgetCatalogues, rememberCatalogue } from "@/lib/ai/pricing";
import { formatTokens, formatUsd } from "@/lib/ai/format";
import { jsonRequest, mockLlmEndpoint, mockOpenRouter, readBody, useTempHome } from "./helpers";

const OR = "https://openrouter.ai/api/v1";

describe("estimate", () => {
  it("counts about four characters per token plus chat framing", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);
    const body = { messages: [{ content: "a".repeat(400) }, { content: "b".repeat(40) }], max_tokens: 1000 };
    // 3 per request + (4 + 100) + (4 + 10)
    expect(estimatePrepared(body, null)).toEqual({ promptTokens: 121, maxCompletionTokens: 1000, costUsd: null });
    const priced = estimatePrepared(body, { prompt: 0.000001, completion: 0.000002 });
    expect(priced.costUsd).toBeCloseTo(121 * 0.000001 + 1000 * 0.000002, 12);
  });

  it("sums estimates, and an unknown part makes the total cost unknown", () => {
    const a = { promptTokens: 10, maxCompletionTokens: 5, costUsd: 0.1 };
    const b = { promptTokens: 1, maxCompletionTokens: 2, costUsd: 0.2 };
    expect(sumEstimates([a, b])).toMatchObject({ promptTokens: 11, maxCompletionTokens: 7 });
    expect(sumEstimates([a, b]).costUsd).toBeCloseTo(0.3);
    expect(sumEstimates([a, { ...b, costUsd: null }]).costUsd).toBeNull();
    expect(sumEstimates([])).toEqual({ promptTokens: 0, maxCompletionTokens: 0, costUsd: 0 });
  });

  it("formats money and tokens", () => {
    expect(formatUsd(0)).toBe("$0.00");
    expect(formatUsd(0.00123)).toBe("$0.0012");
    expect(formatUsd(1.5)).toBe("$1.50");
    expect(formatTokens(999)).toBe("999");
    expect(formatTokens(1500)).toBe("1.5k");
    expect(formatTokens(25_000)).toBe("25k");
    expect(formatTokens(2_500_000)).toBe("2.5M");
  });
});

describe("pricing cache", () => {
  afterEach(() => forgetCatalogues());

  it("remembers known prices per endpoint, skips unknown ones, and expires after an hour", () => {
    rememberCatalogue("http://x/v1", [
      { id: "known", promptPrice: 0.000001, completionPrice: 0.000002 },
      { id: "unknown", promptPrice: null, completionPrice: null },
    ], 1000);
    expect(cachedPricing("known", "http://x/v1")).toEqual({ prompt: 0.000001, completion: 0.000002 });
    expect(cachedPricing("unknown", "http://x/v1")).toBeNull();
    expect(cachedPricing("known", "http://other/v1")).toBeNull();
    expect(catalogueFresh("http://x/v1", 1000 + 59 * 60_000)).toBe(true);
    expect(catalogueFresh("http://x/v1", 1000 + 61 * 60_000)).toBe(false);
    expect(catalogueFresh("http://never/v1")).toBe(false);
  });

  it("prices finished calls only when everything is known", () => {
    const pricing = { prompt: 0.001, completion: 0.002 };
    expect(costFromUsage(pricing, 10, 5)).toBeCloseTo(0.02);
    expect(costFromUsage(null, 10, 5)).toBeNull();
    expect(costFromUsage(pricing, undefined, 5)).toBeNull();
  });
});

describe("spend cap, usage totals and dry runs", () => {
  let client: typeof import("@/lib/ai/client");
  let budget: typeof import("@/lib/ai/budget");
  let usage: typeof import("@/lib/server/usage");
  let settings: typeof import("@/lib/settings");
  let db: ReturnType<typeof import("@/db").getDb>;
  let schema: typeof import("@/db/schema");
  let routes: {
    settings: typeof import("@/app/api/settings/route");
    usage: typeof import("@/app/api/usage/route");
    suggest: typeof import("@/app/api/suggest/route");
    compile: typeof import("@/app/api/rules/compile/route");
    improve: typeof import("@/app/api/rules/improve/route");
    propose: typeof import("@/app/api/rules/propose/route");
    generate: typeof import("@/app/api/parsers/generate/route");
  };
  const answer = z.object({ answer: z.number() });
  let seq = 0;

  const logCall = (task: string, costUsd: number | null, createdAt = new Date().toISOString(), ok = true) =>
    db.insert(schema.llmCalls)
      .values({ id: `call-${seq++}`, task, model: "m", promptTokens: 100, completionTokens: 20, costUsd, durationMs: 5, ok, error: null, createdAt })
      .run();

  beforeAll(async () => {
    useTempHome("ai-cost");
    client = await import("@/lib/ai/client");
    budget = await import("@/lib/ai/budget");
    usage = await import("@/lib/server/usage");
    settings = await import("@/lib/settings");
    db = (await import("@/db")).getDb();
    schema = await import("@/db/schema");
    routes = {
      settings: await import("@/app/api/settings/route"),
      usage: await import("@/app/api/usage/route"),
      suggest: await import("@/app/api/suggest/route"),
      compile: await import("@/app/api/rules/compile/route"),
      improve: await import("@/app/api/rules/improve/route"),
      propose: await import("@/app/api/rules/propose/route"),
      generate: await import("@/app/api/parsers/generate/route"),
    };
    const now = new Date().toISOString();
    db.insert(schema.accounts).values({ id: "acc", org: "Example Bank", person: "Demo Person", type: "checking", currency: "EUR", createdAt: now }).run();
    for (let index = 0; index < 25; index += 1) {
      db.insert(schema.transactions)
        .values({
          id: `t${index}`,
          accountId: "acc",
          fingerprint: `fp-${index}`,
          similarityKey: `sk-${index}`,
          postedAt: "2026-01-02",
          amountCents: -100 - index,
          currency: "EUR",
          description: index < 3 ? "CARD PAYMENT CORNER GROCER" : `CARD PAYMENT SHOP ${index}`,
          counterparty: "",
          status: "uncategorized",
          createdAt: now,
          updatedAt: now,
        })
        .run();
    }
    db.insert(schema.statements)
      .values({ id: "st", accountId: "acc", filename: "jan.csv", fileHash: "x", raw: "Date,Description,Amount\n2026-01-02,SHOP,-1.00\n", createdAt: now })
      .run();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.OPENROUTER_API_KEY;
    db.delete(schema.llmCalls).run();
    settings.saveSettings({ monthlySpendCapUsd: null, baseUrl: "" });
    forgetCatalogues();
  });

  it("counts only this UTC month's known costs", () => {
    const now = new Date("2026-03-15T12:00:00Z");
    logCall("categorize", 0.5, "2026-03-01T00:00:00.000Z");
    logCall("categorize", 0.25, "2026-03-10T00:00:00.000Z");
    logCall("categorize", null, "2026-03-11T00:00:00.000Z");
    logCall("categorize", 9, "2026-02-28T23:59:59.000Z");
    expect(budget.monthStart(now)).toBe("2026-03-01T00:00:00.000Z");
    expect(budget.monthToDateSpendUsd(now)).toBeCloseTo(0.75);
  });

  it("does not block without a cap, or with unknown cost under the cap", () => {
    logCall("rule", 5);
    expect(budget.checkBudget(1).blocked).toBe(false);
    settings.saveSettings({ monthlySpendCapUsd: 10 });
    expect(budget.checkBudget(null)).toMatchObject({ blocked: false, capUsd: 10, spentUsd: 5 });
    expect(budget.checkBudget(4.99).blocked).toBe(false);
    expect(budget.checkBudget(5.01)).toMatchObject({ blocked: true, message: expect.stringContaining("could cost up to") });
  });

  it("stops calls once the cap is reached: nothing is sent and nothing is logged", async () => {
    process.env.OPENROUTER_API_KEY = "k";
    settings.saveSettings({ monthlySpendCapUsd: 1 });
    logCall("categorize", 1);
    const { fetch } = mockOpenRouter(() => ({ answer: 1 }));
    await expect(client.chatJson({ task: "rule", system: "s", user: "u", schema: answer })).rejects.toMatchObject({
      name: "AiError",
      status: 402,
      message: expect.stringMatching(/Monthly AI spend cap reached: \$1\.00 of \$1\.00.*No model call was made/),
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(db.select().from(schema.llmCalls).all()).toHaveLength(1);
  });

  it("refuses a call whose estimated cost would pass the cap", async () => {
    process.env.OPENROUTER_API_KEY = "k";
    settings.saveSettings({ monthlySpendCapUsd: 0.01 });
    rememberCatalogue(OR, [{ id: "pricey/model", promptPrice: 0.001, completionPrice: 0.001 }]);
    const { fetch } = mockOpenRouter(() => ({ answer: 1 }));
    await expect(client.chatJson({ task: "rule", model: "pricey/model", system: "s", user: "u", schema: answer })).rejects.toThrow(/would take .* past the \$0\.01/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("checks the cap before the repair retry too", async () => {
    process.env.OPENROUTER_API_KEY = "k";
    settings.saveSettings({ monthlySpendCapUsd: 0.00005 });
    // The mock reports cost 0.0001 per call, so the first (invalid) answer pushes the month over the cap.
    const { calls } = mockOpenRouter(() => ({ answer: "not a number" }));
    await expect(client.chatJson({ task: "rule", system: "s", user: "u", schema: answer })).rejects.toMatchObject({ status: 402 });
    expect(calls).toHaveLength(1);
  });

  it("lets local calls with unknown pricing through under a cap, and logs them with a null cost", async () => {
    settings.saveSettings({ monthlySpendCapUsd: 0.000001, baseUrl: "http://localhost:11434/v1" });
    mockLlmEndpoint("http://localhost:11434/", () => ({ answer: 2 }));
    expect((await client.chatJson({ task: "rule", system: "s", user: "u", schema: answer })).data.answer).toBe(2);
    expect(db.select().from(schema.llmCalls).all()[0].costUsd).toBeNull();
  });

  it("prices a call from the catalogue when the endpoint reports no cost", async () => {
    settings.saveSettings({ baseUrl: "http://gateway.test/v1" });
    rememberCatalogue("http://gateway.test/v1", [{ id: "gw/model", promptPrice: 0.001, completionPrice: 0.002 }]);
    mockLlmEndpoint("http://gateway.test/", () => ({ answer: 3 }));
    const result = await client.chatJson({ task: "rule", model: "gw/model", system: "s", user: "u", schema: answer });
    expect(result.usage.costUsd).toBeCloseTo(10 * 0.001 + 5 * 0.002);
    expect(db.select().from(schema.llmCalls).all()[0].costUsd).toBeCloseTo(0.02);
  });

  it("per-task totals match llm_calls exactly", async () => {
    logCall("categorize", 0.1);
    logCall("categorize", null, undefined, false);
    logCall("rule", 0.05);
    logCall("parser", 0.2, "2020-01-01T00:00:00.000Z");
    const summary = usage.usageSummary();
    const raw = db.select().from(schema.llmCalls).all();
    for (const row of summary.allTime) {
      const mine = raw.filter((entry) => entry.task === row.task);
      expect(row.calls).toBe(mine.length);
      expect(row.failed).toBe(mine.filter((entry) => !entry.ok).length);
      expect(row.promptTokens).toBe(mine.reduce((total, entry) => total + (entry.promptTokens ?? 0), 0));
      expect(row.completionTokens).toBe(mine.reduce((total, entry) => total + (entry.completionTokens ?? 0), 0));
      expect(row.costUsd).toBeCloseTo(mine.reduce((total, entry) => total + (entry.costUsd ?? 0), 0));
      expect(row.unknownCostCalls).toBe(mine.filter((entry) => entry.costUsd === null).length);
    }
    expect(summary.allTime.map((row) => row.task)).toEqual(["categorize", "parser", "rule"]);
    expect(summary.thisMonth.map((row) => row.task)).toEqual(["categorize", "rule"]);
    expect(summary.monthToDateUsd).toBeCloseTo(0.15);
    const fromRoute = await readBody<{ allTime: unknown[]; capUsd: number | null }>(await routes.usage.GET());
    expect(fromRoute.allTime).toHaveLength(3);
    expect(fromRoute.capUsd).toBeNull();
  });

  it("settings route stores, validates and clears the cap", async () => {
    expect((await routes.settings.PATCH(jsonRequest("PATCH", "/api/settings", { monthlySpendCapUsd: -1 }))).status).toBe(422);
    const saved = await readBody<{ settings: { monthlySpendCapUsd: number | null } }>(
      await routes.settings.PATCH(jsonRequest("PATCH", "/api/settings", { monthlySpendCapUsd: 5 })),
    );
    expect(saved.settings.monthlySpendCapUsd).toBe(5);
    await routes.settings.PATCH(jsonRequest("PATCH", "/api/settings", { monthlySpendCapUsd: null }));
    expect(settings.getSettings().monthlySpendCapUsd).toBeNull();
  });

  type Dry = {
    dryRun: boolean;
    toModel?: number;
    ruleMatched?: number;
    preflight: { calls: number; models: string[]; endpoint: string; estimate: { promptTokens: number; maxCompletionTokens: number; costUsd: number | null }; pricingKnown: boolean; budget: { blocked: boolean } };
  };

  it("suggest dry run estimates every chunk from the real requests and changes nothing", async () => {
    process.env.OPENROUTER_API_KEY = "k";
    db.insert(schema.rules)
      .values({
        id: "r1",
        promptText: "Grocer is groceries",
        matcher: JSON.stringify({ all: [{ field: "description", op: "contains", value: "corner grocer" }] }),
        categoryPath: "Expenses:Food",
        status: "approved",
        provenance: "user",
        priority: 10,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
      .run();
    const catalogue = vi.fn(async (url: string | URL | Request) => {
      if (!String(url).endsWith("/models")) throw new Error(`model call during a dry run: ${String(url)}`);
      return new Response(JSON.stringify({ data: [{ id: "openai/gpt-4o-mini", pricing: { prompt: "0.00000015", completion: "0.0000006" } }] }));
    });
    vi.stubGlobal("fetch", catalogue);
    const ids = Array.from({ length: 25 }, (_, index) => `t${index}`);
    const body = await readBody<Dry>(await routes.suggest.POST(jsonRequest("POST", "/api/suggest", { ids, dryRun: true })));
    expect(body).toMatchObject({ dryRun: true, ruleMatched: 3, toModel: 22 });
    expect(body.preflight).toMatchObject({ calls: 2, models: ["openai/gpt-4o-mini"], endpoint: "OpenRouter", pricingKnown: true, budget: { blocked: false } });
    expect(body.preflight.estimate.maxCompletionTokens).toBe(6000);
    expect(body.preflight.estimate.promptTokens).toBeGreaterThan(100);
    expect(body.preflight.estimate.costUsd).toBeGreaterThan(0);
    expect(catalogue).toHaveBeenCalledTimes(1);
    expect(db.select().from(schema.transactions).all().every((row) => row.status === "uncategorized")).toBe(true);
    expect(db.select().from(schema.llmCalls).all()).toHaveLength(0);

    // Rules only: no model call, so nothing to confirm.
    const rulesOnly = await readBody<Dry>(await routes.suggest.POST(jsonRequest("POST", "/api/suggest", { ids: ["t0"], dryRun: true })));
    expect(rulesOnly.preflight.calls).toBe(0);
    db.delete(schema.rules).run();
  });

  it("other AI routes answer a dry run without calling the model, and show tokens only when pricing is unknown", async () => {
    settings.saveSettings({ baseUrl: "http://localhost:11434/v1" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL | Request) => {
        if (!String(url).endsWith("/models")) throw new Error("model call during a dry run");
        return new Response(JSON.stringify({ data: [{ id: "llama3.1:8b" }] }));
      }),
    );
    const responses = [
      await routes.compile.POST(jsonRequest("POST", "/api/rules/compile", { instruction: "corner grocer is groceries", dryRun: true })),
      await routes.improve.POST(jsonRequest("POST", "/api/rules/improve", { prompt: "grocer", dryRun: true })),
      await routes.propose.POST(jsonRequest("POST", "/api/rules/propose", { transactionId: "t0", categoryPath: "Expenses:Food", mode: "ai", dryRun: true })),
      await routes.generate.POST(jsonRequest("POST", "/api/parsers/generate", { statementId: "st", dryRun: true })),
    ];
    for (const response of responses) {
      expect(response.status).toBe(200);
      const body = await readBody<Dry>(response);
      expect(body.dryRun).toBe(true);
      expect(body.preflight).toMatchObject({ calls: 1, endpoint: "localhost:11434", pricingKnown: false, estimate: { costUsd: null } });
      expect(body.preflight.estimate.promptTokens).toBeGreaterThan(0);
    }
    expect(db.select().from(schema.parsers).all()).toHaveLength(0);
  });

  it("a dry run reports a reached cap so the UI can refuse before calling", async () => {
    process.env.OPENROUTER_API_KEY = "k";
    settings.saveSettings({ monthlySpendCapUsd: 0.5 });
    logCall("rule", 0.5);
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    const body = await readBody<Dry & { preflight: { budget: { blocked: boolean; message: string } } }>(
      await routes.improve.POST(jsonRequest("POST", "/api/rules/improve", { prompt: "grocer", dryRun: true })),
    );
    expect(body.preflight.pricingKnown).toBe(false); // catalogue unreachable: unknown, not an error
    expect(body.preflight.budget).toMatchObject({ blocked: true, message: expect.stringContaining("cap reached") });
  });
});
