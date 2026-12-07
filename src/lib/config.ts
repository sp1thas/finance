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
  /** Sent to OpenRouter as X-OpenRouter-Title for app attribution. */
  appName: string;
  autoAccept: boolean;
  autoAcceptThreshold: number;
  reviewBatchSize: number;
};

export const DEFAULT_SETTINGS: Settings = {
  models: DEFAULT_MODELS,
  apiKey: "",
  appName: "Ledgerlens",
  autoAccept: false,
  autoAcceptThreshold: 0.9,
  reviewBatchSize: 40,
};
