import { z } from "zod";
import { getDb } from "@/db";
import { llmCalls } from "@/db/schema";
import { ulid } from "@/lib/ids";
import { getSettings, modelFor, resolveApiKey, resolveBaseUrl } from "@/lib/settings";
import { endpointLabel, isOpenRouter } from "./endpoint";
import { openRouterHeaders } from "./headers";
import { checkBudget } from "./budget";
import { estimatePrepared } from "./estimate";
import { cachedPricing, costFromUsage, rememberCatalogue } from "./pricing";
import { Redactor, type RedactionCounts } from "./redact";
import { redactionNames } from "@/lib/server/redaction";
import type { ModelTask, Settings } from "@/lib/config";

/** Headers for a request to the configured endpoint. */
function requestHeaders(baseUrl: string, apiKey: string, appName: string): Record<string, string> {
  if (isOpenRouter(baseUrl)) return openRouterHeaders({ apiKey, appName });
  // A custom endpoint gets no OpenRouter attribution, and no Authorization header without a key.
  return {
    "Content-Type": "application/json",
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
  };
}

export class AiError extends Error {
  status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "AiError";
    this.status = status;
  }
}

export type ModelInfo = {
  id: string;
  name: string;
  contextLength: number;
  /** USD per token; null when the endpoint publishes no pricing (local servers). */
  promptPrice: number | null;
  completionPrice: number | null;
};

export type ChatJsonArgs<T> = {
  task: ModelTask;
  model?: string;
  system: string;
  user: string;
  schema: z.ZodType<T>;
  temperature?: number;
  maxTokens?: number;
  maxAttempts?: number;
};

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

/** The JSON body of a chat completions request, exactly as it is sent. */
export type ChatRequestBody = {
  model: string;
  messages: ChatMessage[];
  temperature: number;
  max_tokens: number;
  response_format?: { type: "json_object" };
  usage?: { include: true };
};

/** The first attempt of a call: where it goes and the exact body. */
export type PreparedChat = {
  task: ModelTask;
  url: string;
  endpoint: string;
  body: ChatRequestBody;
  /** Distinct values replaced by placeholders, or null when redaction is off. */
  redaction: RedactionCounts | null;
};

export type ChatJsonResult<T> = {
  data: T;
  model: string;
  usage: { promptTokens?: number; completionTokens?: number; costUsd?: number };
};

function extractJson(raw: string): unknown {
  let text = (raw ?? "").trim();
  if (!text) throw new Error("empty response");
  text = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) throw new Error("no JSON object in response");
  const slice = text.slice(start, end + 1);
  try {
    return JSON.parse(slice);
  } catch {
    const repaired = slice
      .replace(/,\s*([}\]])/g, "$1")
      .replace(/[\u201c\u201d]/g, '"');
    return JSON.parse(repaired);
  }
}

function record(call: {
  task: string;
  model: string;
  promptTokens?: number;
  completionTokens?: number;
  costUsd?: number;
  durationMs: number;
  ok: boolean;
  error?: string;
}) {
  try {
    getDb()
      .insert(llmCalls)
      .values({
        id: ulid(),
        task: call.task,
        model: call.model,
        promptTokens: call.promptTokens ?? null,
        completionTokens: call.completionTokens ?? null,
        costUsd: call.costUsd ?? null,
        durationMs: call.durationMs,
        ok: call.ok,
        error: call.error ?? null,
        createdAt: new Date().toISOString(),
      })
      .run();
  } catch {
    // Telemetry must never break a categorisation.
  }
}

/** True when an error body says the server does not support `response_format`. */
function rejectsResponseFormat(status: number, detail: string): boolean {
  return status >= 400 && status < 500 && /response_format|json_object/i.test(detail);
}

/**
 * Builds the request for a call without sending it. chatJson sends exactly
 * this body on its first attempt, so estimates (and previews) computed from
 * it describe the real request.
 */
export function prepareChat<T>(args: ChatJsonArgs<T>, settings: Settings = getSettings()): PreparedChat {
  return prepareWithRedactor(args, settings).prepared;
}

/** prepareChat plus the redactor that can put the placeholders back; it never leaves the server. */
function prepareWithRedactor<T>(args: ChatJsonArgs<T>, settings: Settings): { prepared: PreparedChat; redactor: Redactor | null } {
  const redactor = settings.redactBeforeSending ? new Redactor(redactionNames()) : null;
  const user = redactor ? redactor.redactMessage(args.user) : args.user;
  const baseUrl = resolveBaseUrl(settings);
  const openRouter = isOpenRouter(baseUrl);
  const schema = z.toJSONSchema(args.schema, { io: "output", unrepresentable: "any" });
  const prepared: PreparedChat = {
    task: args.task,
    url: `${baseUrl}/chat/completions`,
    endpoint: endpointLabel(baseUrl),
    body: {
      model: args.model ?? settings.models[args.task] ?? modelFor(args.task),
      messages: [
        {
          role: "system",
          content: `${args.system}\n\nReply with one JSON object only: no prose, no markdown fences. It must validate against this JSON Schema:\n${JSON.stringify(schema)}`,
        },
        { role: "user", content: user },
      ],
      temperature: args.temperature ?? 0.1,
      max_tokens: args.maxTokens ?? 2000,
      response_format: { type: "json_object" },
      // OpenRouter-only extension; other servers do not need to see it.
      ...(openRouter ? { usage: { include: true as const } } : {}),
    },
    redaction: redactor ? redactor.counts : null,
  };
  return { prepared, redactor };
}

/**
 * One JSON-structured completion against the configured OpenAI-compatible
 * endpoint (OpenRouter by default), validated by zod, with one repair round
 * trip when the model drifts. `json_object` mode is used instead of strict
 * json_schema so any model in the catalogue can be selected; a custom server
 * that rejects `response_format` is retried once without it, since the prompt
 * already asks for bare JSON.
 */
export async function chatJson<T>(args: ChatJsonArgs<T>): Promise<ChatJsonResult<T>> {
  const settings = getSettings();
  const baseUrl = resolveBaseUrl(settings);
  const openRouter = isOpenRouter(baseUrl);
  const label = endpointLabel(baseUrl);
  const apiKey = resolveApiKey(settings);
  if (!apiKey && openRouter) {
    throw new AiError("No OpenRouter API key. Add one in Settings or set OPENROUTER_API_KEY.", 412);
  }
  const { prepared, redactor } = prepareWithRedactor(args, settings);
  const { url: endpoint } = prepared;
  let useResponseFormat = true;
  const model = prepared.body.model;
  const maxAttempts = args.maxAttempts ?? 2;
  const pricing = cachedPricing(model, baseUrl);
  const messages: ChatMessage[] = [...prepared.body.messages];

  let lastError = "";
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const { response_format: responseFormat, ...rest } = prepared.body;
    const body: ChatRequestBody = { ...rest, messages, ...(useResponseFormat ? { response_format: responseFormat } : {}) };
    // The monthly cap is checked before every request, retries included.
    const budget = checkBudget(estimatePrepared(body, pricing).costUsd);
    if (budget.blocked) throw new AiError(budget.message, 402);
    const started = Date.now();
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: requestHeaders(baseUrl, apiKey, settings.appName),
        body: JSON.stringify(body),
        // An API endpoint has no business redirecting; never replay the key elsewhere.
        redirect: "error",
        signal: AbortSignal.timeout(120_000),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      record({ task: args.task, model, durationMs: Date.now() - started, ok: false, error: message });
      throw new AiError(`Could not reach ${label}: ${message}`);
    }

    const text = await response.text();
    if (!response.ok) {
      let detail = text.slice(0, 400);
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string } };
        detail = parsed.error?.message ?? detail;
      } catch {
        // keep the raw slice
      }
      record({
        task: args.task,
        model,
        durationMs: Date.now() - started,
        ok: false,
        error: `${response.status}: ${detail}`,
      });
      if (!openRouter && useResponseFormat && rejectsResponseFormat(response.status, detail)) {
        useResponseFormat = false;
        attempt -= 1; // a capability probe, not a model attempt
        continue;
      }
      throw new AiError(`${model}: ${detail}`, response.status);
    }

    let payload: {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
      model?: string;
    };
    try {
      payload = JSON.parse(text);
    } catch {
      throw new AiError(`${label} returned a non-JSON response`);
    }

    const raw = payload.choices?.[0]?.message?.content ?? "";
    const usage = {
      promptTokens: payload.usage?.prompt_tokens,
      completionTokens: payload.usage?.completion_tokens,
      // OpenRouter reports the cost; otherwise it is priced from the catalogue when
      // the model's pricing is known, and left unknown (null in llm_calls) when not.
      costUsd:
        typeof payload.usage?.cost === "number"
          ? payload.usage.cost
          : (costFromUsage(pricing, payload.usage?.prompt_tokens, payload.usage?.completion_tokens) ?? undefined),
    };

    try {
      const parsed = args.schema.safeParse(extractJson(raw));
      if (parsed.success) {
        record({ task: args.task, model, ...usage, durationMs: Date.now() - started, ok: true });
        // Placeholders in the answer are restored locally before anyone sees or stores it.
        const data = redactor ? redactor.restore(parsed.data) : parsed.data;
        return { data, model: payload.model ?? model, usage };
      }
      lastError = parsed.error.issues
        .slice(0, 6)
        .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
        .join("; ");
    } catch (error) {
      lastError = error instanceof Error ? error.message : "invalid JSON";
    }

    record({
      task: args.task,
      model,
      ...usage,
      durationMs: Date.now() - started,
      ok: false,
      error: lastError,
    });

    messages.push({ role: "assistant", content: raw.slice(0, 4000) });
    messages.push({
      role: "user",
      content: `That response could not be used: ${lastError}. Return the corrected JSON object only.`,
    });
  }

  throw new AiError(`The model did not return valid JSON. ${lastError}`);
}

function parsePrice(value: string | number | undefined): number | null {
  if (value === undefined || value === null || value === "") return null;
  const price = Number(value);
  return Number.isFinite(price) && price >= 0 ? price : null;
}

/**
 * The model catalogue of the configured endpoint (`GET {base}/models`).
 * OpenRouter adds names, context length and pricing; a local server usually
 * returns ids only, and its prices stay null (unknown, not free).
 */
export async function listModels(): Promise<ModelInfo[]> {
  const settings = getSettings();
  const baseUrl = resolveBaseUrl(settings);
  const openRouter = isOpenRouter(baseUrl);
  const apiKey = resolveApiKey(settings);
  const response = await fetch(`${baseUrl}/models`, {
    // OpenRouter's catalogue is public; only a custom endpoint gets the key.
    ...(openRouter
      ? { next: { revalidate: 3600 } }
      : { headers: requestHeaders(baseUrl, apiKey, settings.appName), cache: "no-store" as const }),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new AiError(`Could not list models from ${endpointLabel(baseUrl)} (${response.status})`);
  const payload = (await response.json()) as {
    data?: {
      id: string;
      name?: string;
      context_length?: number;
      pricing?: { prompt?: string | number; completion?: string | number };
    }[];
  };
  const allowlist = (process.env.OPENROUTER_MODEL_ALLOWLIST ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  const models = (Array.isArray(payload.data) ? payload.data : [])
    .filter((model) => typeof model?.id === "string")
    .filter((model) => (allowlist.length === 0 ? true : allowlist.includes(model.id)))
    .map((model) => ({
      id: model.id,
      name: model.name ?? model.id,
      contextLength: model.context_length ?? 0,
      promptPrice: parsePrice(model.pricing?.prompt),
      completionPrice: parsePrice(model.pricing?.completion),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  rememberCatalogue(baseUrl, models);
  return models;
}
