import { z } from "zod";
import { getDb } from "@/db";
import { llmCalls } from "@/db/schema";
import { ulid } from "@/lib/ids";
import { getSettings, modelFor, resolveApiKey, resolveBaseUrl } from "@/lib/settings";
import { endpointLabel, isOpenRouter } from "./endpoint";
import { openRouterHeaders } from "./headers";
import type { ModelTask } from "@/lib/config";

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

type ChatJsonArgs<T> = {
  task: ModelTask;
  model?: string;
  system: string;
  user: string;
  schema: z.ZodType<T>;
  temperature?: number;
  maxTokens?: number;
  maxAttempts?: number;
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
  const endpoint = `${baseUrl}/chat/completions`;
  let useResponseFormat = true;
  const model = args.model ?? modelFor(args.task);
  const maxAttempts = args.maxAttempts ?? 2;
  const schema = z.toJSONSchema(args.schema, { io: "output", unrepresentable: "any" });

  const messages: { role: "system" | "user" | "assistant"; content: string }[] = [
    {
      role: "system",
      content: `${args.system}\n\nReply with one JSON object only: no prose, no markdown fences. It must validate against this JSON Schema:\n${JSON.stringify(schema)}`,
    },
    { role: "user", content: args.user },
  ];

  let lastError = "";
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const started = Date.now();
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: requestHeaders(baseUrl, apiKey, settings.appName),
        body: JSON.stringify({
          model,
          messages,
          temperature: args.temperature ?? 0.1,
          max_tokens: args.maxTokens ?? 2000,
          ...(useResponseFormat ? { response_format: { type: "json_object" } } : {}),
          // OpenRouter-only extension; other servers do not need to see it.
          ...(openRouter ? { usage: { include: true } } : {}),
        }),
        // An API endpoint has no business redirecting; never replay the key elsewhere.
        redirect: "error",
        signal: AbortSignal.timeout(120_000),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      record({ task: args.task, model, durationMs: Date.now() - started, ok: false, error: message });
      throw new AiError(`Could not reach ${label}: ${message}`);
    }

    const body = await response.text();
    if (!response.ok) {
      let detail = body.slice(0, 400);
      try {
        const parsed = JSON.parse(body) as { error?: { message?: string } };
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
      payload = JSON.parse(body);
    } catch {
      throw new AiError(`${label} returned a non-JSON response`);
    }

    const raw = payload.choices?.[0]?.message?.content ?? "";
    const usage = {
      promptTokens: payload.usage?.prompt_tokens,
      completionTokens: payload.usage?.completion_tokens,
      // Only OpenRouter reports a cost; elsewhere it is unknown and stored as null.
      costUsd: typeof payload.usage?.cost === "number" ? payload.usage.cost : undefined,
    };

    try {
      const parsed = args.schema.safeParse(extractJson(raw));
      if (parsed.success) {
        record({ task: args.task, model, ...usage, durationMs: Date.now() - started, ok: true });
        return { data: parsed.data, model: payload.model ?? model, usage };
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

  return (Array.isArray(payload.data) ? payload.data : [])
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
}
