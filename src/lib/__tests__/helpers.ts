import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vi } from "vitest";

/**
 * Shared test plumbing. Call `useTempHome` before importing anything that
 * touches `@/db`, so each test file gets its own throwaway SQLite database.
 */
export function useTempHome(prefix: string): string {
  const home = mkdtempSync(join(tmpdir(), `pennyloom-${prefix}-`));
  process.env.TXN_HOME = home;
  return home;
}

export const ORIGIN = "http://localhost:3000";

/** A same-origin JSON request, as the browser UI sends it. */
export function jsonRequest(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      origin: ORIGIN,
      host: "localhost:3000",
      ...headers,
    },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}

export function routeParams<T extends Record<string, string>>(params: T): { params: Promise<T> } {
  return { params: Promise.resolve(params) };
}

export async function readBody<T = Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

type ChatBody = { model: string; messages: { role: string; content: string }[] };

/**
 * Replaces global fetch with a fake OpenRouter. `reply` gets the parsed request
 * and returns the assistant content (a value is JSON-encoded) or a Response.
 * No test ever reaches the network: any other URL throws.
 */
export function mockOpenRouter(reply: (body: ChatBody, call: number) => unknown) {
  return mockLlmEndpoint("https://openrouter.ai/", reply);
}

/**
 * Same as mockOpenRouter for any OpenAI-compatible base URL. Responses carry
 * no `cost` unless the endpoint is OpenRouter, as a local server's would not.
 */
export function mockLlmEndpoint(prefix: string, reply: (body: ChatBody, call: number) => unknown) {
  const reportsCost = prefix.startsWith("https://openrouter.ai/");
  let call = 0;
  const calls: ChatBody[] = [];
  const fake = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const target = String(url);
    if (!target.startsWith(prefix)) throw new Error(`Unexpected network call to ${target}`);
    const body = JSON.parse(String(init?.body ?? "{}")) as ChatBody;
    calls.push(body);
    const answer = reply(body, call++);
    if (answer instanceof Response) return answer;
    const content = typeof answer === "string" ? answer : JSON.stringify(answer);
    return new Response(
      JSON.stringify({
        model: "test/model",
        choices: [{ message: { content } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, ...(reportsCost ? { cost: 0.0001 } : {}) },
      }),
      { status: 200 },
    );
  });
  vi.stubGlobal("fetch", fake);
  return { fetch: fake, calls };
}

/** The JSON user message the app sent to the model. */
export function userPayload(body: ChatBody): Record<string, unknown> {
  const message = body.messages.filter((entry) => entry.role === "user")[0];
  return JSON.parse(message?.content ?? "{}") as Record<string, unknown>;
}
