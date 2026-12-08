import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  EndpointError,
  OPENROUTER_BASE_URL,
  endpointLabel,
  isOpenRouter,
  normalizeBaseUrl,
  safeBaseUrl,
  sameOrigin,
} from "@/lib/ai/endpoint";
import { jsonRequest, mockLlmEndpoint, mockOpenRouter, readBody, useTempHome } from "./helpers";

describe("normalizeBaseUrl", () => {
  it("accepts http and https, local and LAN hosts, and trims a trailing slash", () => {
    expect(normalizeBaseUrl(" http://localhost:11434/v1/ ")).toBe("http://localhost:11434/v1");
    expect(normalizeBaseUrl("http://127.0.0.1:1234/v1")).toBe("http://127.0.0.1:1234/v1");
    expect(normalizeBaseUrl("http://192.168.1.20:8080/v1")).toBe("http://192.168.1.20:8080/v1");
    expect(normalizeBaseUrl("http://[::1]:11434/v1")).toBe("http://[::1]:11434/v1");
    expect(normalizeBaseUrl("https://openrouter.ai/api/v1")).toBe(OPENROUTER_BASE_URL);
  });

  it.each([
    ["", /Enter a base URL/],
    ["localhost:11434", /Only http/], // parses as scheme "localhost:"
    ["not a url", /not a valid URL/],
    ["file:///etc/passwd", /Only http/],
    ["ftp://example.test/v1", /Only http/],
    ["javascript:alert(1)", /Only http/],
    ["gopher://127.0.0.1:6379/_", /Only http/],
    ["http://user:secret@localhost:11434/v1", /credentials/],
    ["http://token@localhost:11434/v1", /credentials/],
    ["http://localhost:11434/v1#x", /fragment/],
    ["http://localhost:11434/v1?key=abc", /query/],
    [`http://localhost/${"a".repeat(300)}`, /longer than/],
  ])("rejects %s with a clear message", (input, message) => {
    expect(() => normalizeBaseUrl(input)).toThrow(EndpointError);
    expect(() => normalizeBaseUrl(input)).toThrow(message);
  });

  it("has safe helpers that never throw", () => {
    expect(safeBaseUrl(undefined)).toBeNull();
    expect(safeBaseUrl("file:///x")).toBeNull();
    expect(safeBaseUrl("http://localhost:1234/v1/")).toBe("http://localhost:1234/v1");
    expect(isOpenRouter("nope")).toBe(false);
    expect(isOpenRouter(OPENROUTER_BASE_URL)).toBe(true);
    expect(isOpenRouter("https://openrouter.ai.evil.test/api/v1")).toBe(false);
    expect(endpointLabel(OPENROUTER_BASE_URL)).toBe("OpenRouter");
    expect(endpointLabel("http://localhost:11434/v1")).toBe("localhost:11434");
    expect(endpointLabel("garbage")).toBe("garbage");
    expect(sameOrigin("http://localhost:11434/v1", "http://localhost:11434/other")).toBe(true);
    expect(sameOrigin("http://localhost:11434/v1", "http://localhost:1234/v1")).toBe(false);
    expect(sameOrigin("garbage", "http://localhost")).toBe(false);
  });
});

describe("custom endpoint", () => {
  let client: typeof import("@/lib/ai/client");
  let tasks: typeof import("@/lib/ai/tasks");
  let settings: typeof import("@/lib/settings");
  let route: typeof import("@/app/api/settings/route");
  let db: ReturnType<typeof import("@/db").getDb>;
  let schema: typeof import("@/db/schema");
  const LOCAL = "http://localhost:11434/v1";
  const answer = z.object({ answer: z.number() });

  beforeAll(async () => {
    useTempHome("ai-endpoint");
    client = await import("@/lib/ai/client");
    tasks = await import("@/lib/ai/tasks");
    settings = await import("@/lib/settings");
    route = await import("@/app/api/settings/route");
    db = (await import("@/db")).getDb();
    schema = await import("@/db/schema");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.LLM_API_KEY;
    delete process.env.LLM_BASE_URL;
    settings.saveSettings({ apiKey: "", baseUrl: "" });
  });

  it("defaults to OpenRouter, which still needs a key", async () => {
    expect(settings.resolveBaseUrl()).toBe(OPENROUTER_BASE_URL);
    expect(settings.aiReady()).toBe(false);
    await expect(client.chatJson({ task: "rule", system: "s", user: "u", schema: answer })).rejects.toMatchObject({ status: 412 });
  });

  it("calls a local server without a key, without OpenRouter headers or extensions, and stores cost as null", async () => {
    settings.saveSettings({ baseUrl: LOCAL });
    process.env.OPENROUTER_API_KEY = "or-key-must-not-leak";
    expect(settings.aiReady()).toBe(true);
    expect(settings.resolveApiKey()).toBe("");
    const { fetch, calls } = mockLlmEndpoint(`${LOCAL}/`, () => ({ answer: 3 }));
    const before = db.select().from(schema.llmCalls).all().length;
    const result = await client.chatJson({ task: "categorize", model: "llama3.1:8b", system: "s", user: "u", schema: answer });
    expect(result.data.answer).toBe(3);
    expect(result.usage.costUsd).toBeUndefined();
    expect(String(fetch.mock.calls[0][0])).toBe(`${LOCAL}/chat/completions`);
    const init = fetch.mock.calls[0][1] as RequestInit;
    const headers = new Headers(init.headers);
    expect(headers.get("authorization")).toBeNull();
    expect(headers.get("x-openrouter-title")).toBeNull();
    expect(headers.get("http-referer")).toBeNull();
    expect(init.redirect).toBe("error");
    expect(calls[0]).not.toHaveProperty("usage");
    expect(calls[0]).toMatchObject({ model: "llama3.1:8b", response_format: { type: "json_object" } });
    const logged = db.select().from(schema.llmCalls).all().slice(before);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ ok: true, costUsd: null, promptTokens: 10, completionTokens: 5 });
  });

  it("sends LLM_API_KEY or the settings key to a custom endpoint", async () => {
    settings.saveSettings({ baseUrl: LOCAL });
    process.env.LLM_API_KEY = "local-env-key";
    const first = mockLlmEndpoint(`${LOCAL}/`, () => ({ answer: 1 }));
    await client.chatJson({ task: "rule", system: "s", user: "u", schema: answer });
    expect(new Headers((first.fetch.mock.calls[0][1] as RequestInit).headers).get("authorization")).toBe("Bearer local-env-key");
    settings.saveSettings({ apiKey: "settings-key" });
    const second = mockLlmEndpoint(`${LOCAL}/`, () => ({ answer: 1 }));
    await client.chatJson({ task: "rule", system: "s", user: "u", schema: answer });
    expect(new Headers((second.fetch.mock.calls[0][1] as RequestInit).headers).get("authorization")).toBe("Bearer settings-key");
  });

  it("uses LLM_BASE_URL when settings leave the endpoint empty, and ignores an invalid one", () => {
    process.env.LLM_BASE_URL = "http://localhost:1234/v1/";
    expect(settings.resolveBaseUrl()).toBe("http://localhost:1234/v1");
    process.env.LLM_BASE_URL = "file:///etc/passwd";
    expect(settings.resolveBaseUrl()).toBe(OPENROUTER_BASE_URL);
    settings.saveSettings({ baseUrl: "ftp://stored-garbage" });
    expect(settings.resolveBaseUrl()).toBe(OPENROUTER_BASE_URL);
  });

  it("retries without response_format when the server rejects it", async () => {
    settings.saveSettings({ baseUrl: LOCAL });
    const { calls } = mockLlmEndpoint(`${LOCAL}/`, (body) =>
      "response_format" in body
        ? new Response(JSON.stringify({ error: { message: "'response_format.type' must be 'json_schema'" } }), { status: 400 })
        : { answer: 9 },
    );
    const result = await client.chatJson({ task: "rule", system: "s", user: "u", schema: answer, maxAttempts: 1 });
    expect(result.data.answer).toBe(9);
    expect(calls).toHaveLength(2);
    expect(calls[1]).not.toHaveProperty("response_format");
  });

  it("names the endpoint host when it is unreachable or misbehaves", async () => {
    settings.saveSettings({ baseUrl: LOCAL });
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("ECONNREFUSED"))));
    await expect(client.chatJson({ task: "rule", system: "s", user: "u", schema: answer })).rejects.toThrow(/Could not reach localhost:11434/);
    mockLlmEndpoint(`${LOCAL}/`, () => new Response(JSON.stringify({ error: { message: "model not found" } }), { status: 404 }));
    await expect(client.chatJson({ task: "rule", system: "s", user: "u", schema: answer })).rejects.toMatchObject({ status: 404 });
  });

  it("categorises end to end against a local endpoint", async () => {
    settings.saveSettings({ baseUrl: LOCAL });
    mockLlmEndpoint(`${LOCAL}/`, () => ({
      suggestions: [{ index: 0, categoryPath: "Expenses:Food:Groceries", confidence: 0.8, reason: "grocer" }],
    }));
    const { suggestions } = await tasks.categorizeBatch({
      transactions: [{ index: 0, date: "2026-01-02", amount: 12, currency: "EUR", description: "CORNER GROCER", counterparty: "" }],
      categoryPaths: ["Expenses:Food:Groceries"],
      knownRules: [],
      model: "llama3.1:8b",
    });
    expect(suggestions[0]).toMatchObject({ categoryPath: "Expenses:Food:Groceries", valid: true });
  });

  it("lists a local catalogue with unknown (null) prices, sending the key only there", async () => {
    settings.saveSettings({ baseUrl: LOCAL, apiKey: "k" });
    const fetch = vi.fn(async () => new Response(JSON.stringify({ object: "list", data: [{ id: "llama3.1:8b", object: "model" }, { nope: 1 }] })));
    vi.stubGlobal("fetch", fetch);
    const models = await client.listModels();
    expect(models).toEqual([{ id: "llama3.1:8b", name: "llama3.1:8b", contextLength: 0, promptPrice: null, completionPrice: null }]);
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toBe(`${LOCAL}/models`);
    expect(new Headers(((fetch.mock.calls[0] as unknown[])[1] as RequestInit).headers).get("authorization")).toBe("Bearer k");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    await expect(client.listModels()).rejects.toThrow(/localhost:11434 \(500\)/);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: "x" }))));
    expect(await client.listModels()).toEqual([]);
  });

  it("keeps OpenRouter pricing and treats bad prices as unknown", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ data: [{ id: "a/free", pricing: { prompt: "0", completion: "0" } }, { id: "b/bad", pricing: { prompt: "-1", completion: "abc" } }] })),
      ),
    );
    const models = await client.listModels();
    expect(models[0]).toMatchObject({ id: "a/free", promptPrice: 0, completionPrice: 0 });
    expect(models[1]).toMatchObject({ id: "b/bad", promptPrice: null, completionPrice: null });
  });

  it("settings route validates the base URL with a clear 422", async () => {
    for (const bad of ["file:///etc/passwd", "http://u:p@localhost/v1", "nonsense", "http://localhost/v1?x=1"]) {
      const response = await route.PATCH(jsonRequest("PATCH", "/api/settings", { baseUrl: bad }));
      expect(response.status).toBe(422);
      expect((await readBody<{ error: string }>(response)).error).toMatch(/baseUrl: /);
    }
    expect(settings.getSettings().baseUrl).toBe("");
  });

  it("settings route saves an endpoint, clears a key bound to another server, and resets to the default", async () => {
    settings.saveSettings({ apiKey: "sk-or-secret" });
    const moved = await readBody<{ settings: { baseUrl: string; apiKey: string }; endpoint: { baseUrl: string; openRouter: boolean; ready: boolean }; keyCleared: boolean }>(
      await route.PATCH(jsonRequest("PATCH", "/api/settings", { baseUrl: `${LOCAL}/` })),
    );
    expect(moved).toMatchObject({
      settings: { baseUrl: LOCAL, apiKey: "" },
      endpoint: { baseUrl: LOCAL, openRouter: false, ready: true },
      keyCleared: true,
    });
    expect(settings.getSettings().apiKey).toBe("");

    // Same origin, different path: the key stays.
    settings.saveSettings({ apiKey: "local-key" });
    const samePlace = await readBody<{ keyCleared: boolean }>(await route.PATCH(jsonRequest("PATCH", "/api/settings", { baseUrl: "http://localhost:11434/v2" })));
    expect(samePlace.keyCleared).toBe(false);
    expect(settings.getSettings().apiKey).toBe("local-key");

    // Moving with a new key in the same request keeps the new key.
    await route.PATCH(jsonRequest("PATCH", "/api/settings", { baseUrl: "", apiKey: "sk-or-new" }));
    expect(settings.getSettings()).toMatchObject({ baseUrl: "", apiKey: "sk-or-new" });
    const read = await readBody<{ endpoint: { baseUrl: string; openRouter: boolean } }>(await route.GET());
    expect(read.endpoint).toMatchObject({ baseUrl: OPENROUTER_BASE_URL, openRouter: true });
  });

  it("leaves default OpenRouter behaviour unchanged", async () => {
    process.env.OPENROUTER_API_KEY = "env-key";
    const { fetch, calls } = mockOpenRouter(() => ({ answer: 1 }));
    await client.chatJson({ task: "rule", system: "s", user: "u", schema: answer });
    expect(String(fetch.mock.calls[0][0])).toBe("https://openrouter.ai/api/v1/chat/completions");
    const headers = new Headers((fetch.mock.calls[0][1] as RequestInit).headers);
    expect(headers.get("authorization")).toBe("Bearer env-key");
    expect(headers.get("x-openrouter-title")).toBe("Pennyloom");
    expect(calls[0]).toMatchObject({ usage: { include: true }, response_format: { type: "json_object" } });
  });
});
