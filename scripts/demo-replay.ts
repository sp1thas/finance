/**
 * A replayed, OpenAI-compatible model endpoint for the demo video (`scripts/demo-video.ts`).
 *
 * It answers from `fixtures/demo-video/model-replay.json`: the parser author gets the recorded
 * parser draft, the categoriser gets the recorded suggestion for each transaction it is sent
 * (matched on the bank text), and every answer carries the recorded token counts and cost. No
 * request leaves the machine and nothing is spent; Pennyloom shows the cost line exactly as it
 * would for a real call. `src/lib/__tests__/demo-video.test.ts` checks these answers validate.
 */
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";

export const DEMO_DIR = join(import.meta.dirname, "..", "fixtures", "demo-video");
export const DEMO_STATEMENT = "example-credit-union-2026-03.csv";

type Usage = { prompt_tokens: number; completion_tokens: number; cost: number };

export type Replay = {
  model: string;
  name: string;
  pricing: { prompt: string; completion: string };
  parser: { usage: Usage; draft: unknown };
  categorize: {
    usage: Usage;
    suggestions: { match: string; categoryPath: string; confidence: number; reason: string; vendor: string }[];
  };
};

export function loadReplay(): Replay {
  return JSON.parse(readFileSync(join(DEMO_DIR, "model-replay.json"), "utf8")) as Replay;
}

export function demoStatement(): string {
  return readFileSync(join(DEMO_DIR, DEMO_STATEMENT), "utf8");
}

type ChatBody = { model?: string; messages?: { role: string; content: string }[] };

/** The `GET /models` catalogue: one model, priced, so the pre-call estimate shows a cost. */
export function catalogue(replay: Replay) {
  return {
    data: [{ id: replay.model, name: replay.name, context_length: 128_000, pricing: replay.pricing }],
  };
}

/** The recorded answer to one chat completions request, or null for a task the demo never runs. */
export function answer(replay: Replay, body: ChatBody): { content: unknown; usage: Usage } | null {
  const system = body.messages?.find((message) => message.role === "system")?.content ?? "";
  const user = body.messages?.find((message) => message.role === "user")?.content ?? "{}";
  if (system.startsWith("You are a parser author")) {
    return { content: replay.parser.draft, usage: replay.parser.usage };
  }
  if (system.startsWith("You categorise")) {
    const { transactions = [] } = JSON.parse(user) as { transactions?: { index: number; description: string }[] };
    const suggestions = transactions.flatMap((transaction) => {
      const hit = replay.categorize.suggestions.find((entry) => transaction.description.includes(entry.match));
      return hit
        ? [
            {
              index: transaction.index,
              categoryPath: hit.categoryPath,
              confidence: hit.confidence,
              reason: hit.reason,
              vendor: hit.vendor,
            },
          ]
        : [];
    });
    return { content: { suggestions }, usage: replay.categorize.usage };
  }
  return null;
}

/** Serves the replay on a free loopback port; the base URL ends in `/v1`. */
export async function startReplay(replay: Replay = loadReplay()): Promise<{ baseUrl: string; calls: string[]; close: () => void }> {
  const calls: string[] = [];
  const server: Server = createServer((request, response) => {
    const send = (status: number, payload: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(payload));
    };
    if (request.method === "GET" && request.url === "/v1/models") return send(200, catalogue(replay));
    if (request.method !== "POST" || request.url !== "/v1/chat/completions") return send(404, { error: { message: "not found" } });
    let raw = "";
    request.on("data", (chunk: Buffer) => {
      raw += chunk.toString("utf8");
    });
    request.on("end", () => {
      const body = JSON.parse(raw || "{}") as ChatBody;
      const result = answer(replay, body);
      if (!result) return send(400, { error: { message: "The demo replay has no answer for this request" } });
      calls.push(body.messages?.[0]?.content.slice(0, 30) ?? "");
      // A short pause, so the spinner is visible as it would be for a real call.
      setTimeout(
        () =>
          send(200, {
            id: `replay-${calls.length}`,
            model: replay.model,
            choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify(result.content) } }],
            usage: result.usage,
          }),
        1200,
      );
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return { baseUrl: `http://127.0.0.1:${port}/v1`, calls, close: () => server.close() };
}
