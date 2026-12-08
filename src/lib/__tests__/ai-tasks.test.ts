import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { mockOpenRouter, useTempHome, userPayload } from "./helpers";

let client: typeof import("@/lib/ai/client");
let tasks: typeof import("@/lib/ai/tasks");
let settings: typeof import("@/lib/settings");
let db: ReturnType<typeof import("@/db").getDb>;
let schema: typeof import("@/db/schema");

const SPEC = {
  delimiter: ",",
  headerRow: 0,
  dataStartRow: 1,
  columns: { date: "Date", description: "Description", amount: "Amount" },
  dateFormat: "YYYY-MM-DD",
};

beforeAll(async () => {
  useTempHome("ai");
  client = await import("@/lib/ai/client");
  tasks = await import("@/lib/ai/tasks");
  settings = await import("@/lib/settings");
  const dbModule = await import("@/db");
  db = dbModule.getDb();
  schema = await import("@/db/schema");
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.OPENROUTER_MODEL_ALLOWLIST;
  settings.saveSettings({ apiKey: "" });
});

const withKey = () => {
  process.env.OPENROUTER_API_KEY = "test-key";
};

describe("chatJson", () => {
  const schemaUnderTest = z.object({ answer: z.number() });

  it("refuses to call out without an API key", async () => {
    const { fetch } = mockOpenRouter(() => ({ answer: 1 }));
    await expect(client.chatJson({ task: "rule", system: "s", user: "u", schema: schemaUnderTest })).rejects.toMatchObject({
      name: "AiError",
      status: 412,
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("prefers the settings key over the environment and sends attribution headers", async () => {
    withKey();
    settings.saveSettings({ apiKey: "settings-key", appName: "Test App" });
    const { fetch, calls } = mockOpenRouter(() => ({ answer: 42 }));
    const result = await client.chatJson({ task: "rule", system: "sys", user: "hello", schema: schemaUnderTest });
    expect(result).toMatchObject({ data: { answer: 42 }, model: "test/model", usage: { promptTokens: 10, completionTokens: 5, costUsd: 0.0001 } });
    const init = fetch.mock.calls[0][1] as RequestInit;
    const headers = new Headers(init.headers);
    expect(headers.get("authorization")).toBe("Bearer settings-key");
    expect(calls[0].model).toBe(settings.modelFor("rule"));
    expect(calls[0].messages[0].content).toContain("JSON Schema");
    settings.saveSettings({ appName: "Pennyloom" });
  });

  it("strips fences, repairs trailing commas and smart quotes", async () => {
    withKey();
    mockOpenRouter(() => "Sure! ```json\n{ \u201canswer\u201d: 7, }\n```");
    expect((await client.chatJson({ task: "rule", system: "s", user: "u", schema: schemaUnderTest })).data).toEqual({ answer: 7 });
  });

  it("retries once with the validation error appended, then succeeds", async () => {
    withKey();
    const { calls } = mockOpenRouter((_body, call) => (call === 0 ? { answer: "seven" } : { answer: 7 }));
    const result = await client.chatJson({ task: "rule", system: "s", user: "u", schema: schemaUnderTest });
    expect(result.data.answer).toBe(7);
    expect(calls).toHaveLength(2);
    const repair = calls[1].messages.at(-1)!;
    expect(repair.role).toBe("user");
    expect(repair.content).toMatch(/answer:/);
  });

  it("gives up after the retry and records failed calls", async () => {
    withKey();
    const before = db.select().from(schema.llmCalls).all().length;
    const { calls } = mockOpenRouter(() => "no json here");
    await expect(client.chatJson({ task: "rule", system: "s", user: "u", schema: schemaUnderTest })).rejects.toThrow(/did not return valid JSON/);
    expect(calls).toHaveLength(2);
    const logged = db.select().from(schema.llmCalls).all().slice(before);
    expect(logged).toHaveLength(2);
    expect(logged.every((entry) => !entry.ok)).toBe(true);
  });

  it("surfaces OpenRouter errors with their status", async () => {
    withKey();
    mockOpenRouter(() => new Response(JSON.stringify({ error: { message: "Insufficient credits" } }), { status: 402 }));
    await expect(client.chatJson({ task: "rule", system: "s", user: "u", schema: schemaUnderTest })).rejects.toMatchObject({
      status: 402,
      message: expect.stringContaining("Insufficient credits"),
    });
    mockOpenRouter(() => new Response("<html>bad gateway</html>", { status: 502 }));
    await expect(client.chatJson({ task: "rule", system: "s", user: "u", schema: schemaUnderTest })).rejects.toMatchObject({ status: 502 });
  });

  it("cannot reach the real network from a test", async () => {
    withKey();
    await expect(client.chatJson({ task: "rule", system: "s", user: "u", schema: schemaUnderTest })).rejects.toThrow(
      /Network access is disabled in tests/,
    );
  });

  it("handles a network failure and a non-JSON envelope", async () => {
    withKey();
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("ECONNREFUSED"))));
    await expect(client.chatJson({ task: "rule", system: "s", user: "u", schema: schemaUnderTest })).rejects.toThrow(/Could not reach OpenRouter/);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("not json", { status: 200 })));
    await expect(client.chatJson({ task: "rule", system: "s", user: "u", schema: schemaUnderTest })).rejects.toThrow(/non-JSON/);
  });
});

describe("listOpenRouterModels", () => {
  const catalogue = {
    data: [
      { id: "b/model", name: "Beta", context_length: 1000, pricing: { prompt: "0.000001", completion: "0.000002" } },
      { id: "a/model" },
    ],
  };

  it("maps and sorts the catalogue, honouring the allowlist", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(catalogue))));
    const models = await client.listOpenRouterModels();
    expect(models.map((model) => model.name)).toEqual(["a/model", "Beta"]);
    expect(models[1]).toMatchObject({ contextLength: 1000, promptPrice: 0.000001, completionPrice: 0.000002 });
    process.env.OPENROUTER_MODEL_ALLOWLIST = "b/model";
    expect((await client.listOpenRouterModels()).map((model) => model.id)).toEqual(["b/model"]);
  });

  it("throws on an HTTP error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
    await expect(client.listOpenRouterModels()).rejects.toThrow(/503/);
  });
});

describe("tasks", () => {
  it("generateParserDraft validates the spec and warns about invented columns", async () => {
    withKey();
    const { calls } = mockOpenRouter(() => ({
      prompt: "Comma separated, header on the first row, ISO dates.",
      spec: { ...SPEC, columns: { ...SPEC.columns, balance: "Saldo" } },
      warnings: ["model note"],
    }));
    const { draft, model } = await tasks.generateParserDraft({
      account: { org: "Example Bank", person: "Demo Person", type: "checking", currency: "EUR" },
      header: ["Date", "Description", "Amount"],
      rows: [["2026-01-02", "x".repeat(500), "-1.00"]],
      delimiter: ",",
      userNotes: "",
      heuristic: tasks.parserDraftSchema.shape.spec.parse(SPEC),
    });
    expect(model).toBe("test/model");
    expect(draft.spec.columns.amount).toBe("Amount");
    expect(draft.warnings).toEqual(["model note", 'Spec points "balance" at "Saldo", which is not in the header.']);
    const sent = userPayload(calls[0]) as { sampleRows: string[][]; ownerNotes: string };
    expect(sent.sampleRows[0][1]).toHaveLength(120); // cells are truncated before they leave the machine
    expect(sent.ownerNotes).toBe("(none)");
  });

  it("generateParserDraft rejects a spec without an amount column after one retry", async () => {
    withKey();
    const { calls } = mockOpenRouter(() => ({ prompt: "A long enough prompt text here.", spec: { ...SPEC, columns: { date: "Date", description: "Description" } } }));
    await expect(
      tasks.generateParserDraft({
        account: { org: "o", person: "p", type: "t", currency: "EUR" },
        header: ["Date"],
        rows: [],
        delimiter: ",",
        userNotes: "notes",
        heuristic: tasks.parserDraftSchema.shape.spec.parse(SPEC),
      }),
    ).rejects.toThrow(/amount/);
    expect(calls).toHaveLength(2);
  });

  it("categorizeBatch canonicalises known paths and flags invented ones", async () => {
    withKey();
    const allowed = ["Expenses:Food:Groceries", "Income:Salary"];
    mockOpenRouter(() => ({
      suggestions: [
        { index: 0, categoryPath: " expenses:food:groceries ", confidence: 0.9, reason: "grocer", vendor: "grocer" },
        { index: 1, categoryPath: "Expenses:Made:Up", confidence: 1, reason: "invented" },
      ],
    }));
    const { suggestions } = await tasks.categorizeBatch({
      transactions: [
        { index: 0, date: "2026-01-02", amount: 23.4, currency: "EUR", description: "CORNER GROCER", counterparty: "" },
        { index: 1, date: "2026-01-03", amount: 1, currency: "EUR", description: "???", counterparty: "" },
      ],
      categoryPaths: allowed,
      knownRules: [],
    });
    expect(suggestions[0]).toMatchObject({ categoryPath: "Expenses:Food:Groceries", valid: true, vendor: "grocer" });
    expect(suggestions[1]).toMatchObject({ categoryPath: "Expenses:Made:Up", valid: false, vendor: null });
  });

  it("compileRulePrompt, proposeRuleFromExamples and improveRulePrompt return validated drafts", async () => {
    withKey();
    const matcher = { all: [{ field: "vendor", op: "contains", value: "tram" }] };
    mockOpenRouter((body) => {
      const user = userPayload(body);
      if ("ruleInPlainLanguage" in user) return { promptText: "Tram is transport", matcher, categoryPath: "Expenses:Transport" };
      if ("examplesApprovedByOwner" in user) return { promptText: "Tram is transport", matcher };
      return { prompt: "Anything from TRAM PASS goes to Transport.", notes: ["named the merchant"] };
    });
    const compiled = await tasks.compileRulePrompt({ instruction: "tram is transport", categoryPaths: ["Expenses:Transport"], accounts: [] });
    expect(compiled.draft).toMatchObject({ categoryPath: "Expenses:Transport", explanation: "", warnings: [], matcher: { any: [] } });
    const proposal = await tasks.proposeRuleFromExamples({
      categoryPath: "Expenses:Transport",
      examples: [{ description: "TRAM PASS", counterparty: "", vendor: "tram", amount: 30 }],
      existingRules: [],
    });
    expect(proposal.proposal.rationale).toBe("");
    const improved = await tasks.improveRulePrompt({ prompt: "tram", categories: [], accounts: [], existingRules: [] });
    expect(improved).toEqual({ prompt: "Anything from TRAM PASS goes to Transport.", notes: ["named the merchant"], model: "test/model" });
  });

  it("rejects an unsafe regex from the rule compiler", async () => {
    withKey();
    const nested = ["(", "a+", ")+"].join("");
    mockOpenRouter(() => ({ promptText: "Bad regex rule", matcher: { all: [{ field: "description", op: "regex", value: nested }] }, categoryPath: "X" }));
    await expect(tasks.compileRulePrompt({ instruction: "anything", categoryPaths: ["X"], accounts: [] })).rejects.toThrow(/Rejected regex/);
  });
});
