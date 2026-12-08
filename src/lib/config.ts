import { DEFAULT_LOCALE, DEFAULT_THEME, type Locale, type Theme } from "./i18n/config";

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
  /** UI language; mirrored in a cookie so the server renders it without a flash. */
  locale: Locale;
  /** UI colour theme: follow the system, or force light or dark. Also mirrored in a cookie. */
  theme: Theme;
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
  locale: DEFAULT_LOCALE,
  theme: DEFAULT_THEME,
};
