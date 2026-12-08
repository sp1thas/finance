export type ModelTask = "parser" | "categorize" | "rule";

export const MODEL_TASKS: ModelTask[] = ["parser", "categorize", "rule"];

/**
 * Deliberately one small, long-lived model for every task. Settings replaces
 * these with anything the account can reach on OpenRouter.
 */
export const DEFAULT_MODELS: Record<ModelTask, string> = {
  parser: "openai/gpt-4o-mini",
  categorize: "openai/gpt-4o-mini",
  rule: "openai/gpt-4o-mini",
};

export const TASK_LABELS: Record<ModelTask, { title: string; description: string }> = {
  parser: {
    title: "Parser author",
    description: "Reads a statement header and writes the parser prompt and spec.",
  },
  categorize: {
    title: "Categorizer",
    description: "Assigns a COICOP category to batches of unmatched transactions.",
  },
  rule: {
    title: "Rule compiler",
    description: "Turns a plain-language rule into a matcher and tests its scope.",
  },
};

export type Settings = {
  models: Record<ModelTask, string>;
  apiKey: string;
  /**
   * OpenAI-compatible base URL, e.g. http://localhost:11434/v1. Empty means the
   * default (LLM_BASE_URL from the environment, else OpenRouter).
   */
  baseUrl: string;
  /** Sent to OpenRouter as X-OpenRouter-Title for app attribution. */
  appName: string;
  autoAccept: boolean;
  autoAcceptThreshold: number;
  reviewBatchSize: number;
  /** Monthly (UTC calendar month) cap on known model spend in USD; null means no cap. */
  monthlySpendCapUsd: number | null;
  /** Replace IBANs, account numbers and the household's names with placeholders before sending. */
  redactBeforeSending: boolean;
};

export const DEFAULT_SETTINGS: Settings = {
  models: DEFAULT_MODELS,
  apiKey: "",
  baseUrl: "",
  appName: "Pennyloom",
  autoAccept: false,
  autoAcceptThreshold: 0.9,
  reviewBatchSize: 40,
  monthlySpendCapUsd: null,
  redactBeforeSending: false,
};
