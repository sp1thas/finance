/**
 * Token and cost estimates for a chat request, computed before it is sent.
 *
 * There is no tokenizer for every model an endpoint might serve, so prompt
 * tokens use the common rule of thumb of one token per four characters, plus
 * a small fixed overhead per message and per request for the chat framing.
 * Completion tokens are bounded by `max_tokens`, so the cost is an upper bound
 * for one attempt. A failed validation can add one repair attempt.
 */
import type { ModelPricing } from "./pricing";

const CHARS_PER_TOKEN = 4;
const TOKENS_PER_MESSAGE = 4;
const TOKENS_PER_REQUEST = 3;

export type Estimate = {
  promptTokens: number;
  /** The request's max_tokens: the most the model can bill for its answer. */
  maxCompletionTokens: number;
  /** Upper bound in USD for one attempt; null when the model's pricing is unknown. */
  costUsd: number | null;
};

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

export function estimatePrepared(
  body: { messages: { content: string }[]; max_tokens: number },
  pricing: ModelPricing | null,
): Estimate {
  const promptTokens =
    TOKENS_PER_REQUEST +
    body.messages.reduce((sum, message) => sum + TOKENS_PER_MESSAGE + estimateTokens(message.content), 0);
  const maxCompletionTokens = body.max_tokens;
  return {
    promptTokens,
    maxCompletionTokens,
    costUsd: pricing ? promptTokens * pricing.prompt + maxCompletionTokens * pricing.completion : null,
  };
}

/** Sums estimates; the total cost is unknown as soon as one part is. */
export function sumEstimates(estimates: Estimate[]): Estimate {
  return estimates.reduce<Estimate>(
    (total, next) => ({
      promptTokens: total.promptTokens + next.promptTokens,
      maxCompletionTokens: total.maxCompletionTokens + next.maxCompletionTokens,
      costUsd: total.costUsd === null || next.costUsd === null ? null : total.costUsd + next.costUsd,
    }),
    { promptTokens: 0, maxCompletionTokens: 0, costUsd: 0 },
  );
}
