import { getSettings, resolveBaseUrl } from "@/lib/settings";
import { listModels, prepareChat, type ChatJsonArgs, type PreparedChat } from "./client";
import { checkBudget } from "./budget";
import { estimatePrepared, sumEstimates, type Estimate } from "./estimate";
import { cachedPricing, catalogueFresh } from "./pricing";
import type { RedactionCounts } from "./redact";

/**
 * What a model-backed action is about to do, computed from the very requests
 * it will send, without sending them. Every AI route answers `dryRun: true`
 * with this, and the UI shows it before the owner confirms.
 */
export type Preflight = {
  endpoint: string;
  models: string[];
  /** Number of model calls the action makes (a categorisation is chunked). */
  calls: number;
  estimate: Estimate;
  /** False when at least one model has no known pricing: show tokens only. */
  pricingKnown: boolean;
  budget: { capUsd: number | null; spentUsd: number; blocked: boolean; message: string };
  /**
   * What will be sent: the URL and the exact JSON body of every request, as
   * built by the same function chatJson sends from. Redacted when redaction is on.
   */
  requests: { url: string; body: PreparedChat["body"] }[];
  /** Values replaced by placeholders across all requests, or null when redaction is off. */
  redaction: RedactionCounts | null;
};

/** Warms the price cache from the catalogue at most once an hour; failures leave prices unknown. */
async function warmPricing(baseUrl: string): Promise<void> {
  if (catalogueFresh(baseUrl)) return;
  try {
    await listModels();
  } catch {
    // Unknown pricing is a valid answer: tokens are still shown.
  }
}

export async function preflight(requests: ChatJsonArgs<unknown>[]): Promise<Preflight> {
  const settings = getSettings();
  const baseUrl = resolveBaseUrl(settings);
  await warmPricing(baseUrl);
  const prepared: PreparedChat[] = requests.map((request) => prepareChat(request, settings));
  const estimates = prepared.map((entry) => estimatePrepared(entry.body, cachedPricing(entry.body.model, baseUrl)));
  const estimate = sumEstimates(estimates);
  const budget = checkBudget(estimate.costUsd);
  return {
    endpoint: prepared[0]?.endpoint ?? "",
    models: [...new Set(prepared.map((entry) => entry.body.model))],
    calls: prepared.length,
    estimate,
    pricingKnown: estimates.every((entry) => entry.costUsd !== null),
    budget: { capUsd: budget.capUsd, spentUsd: budget.spentUsd, blocked: budget.blocked, message: budget.message },
    requests: prepared.map((entry) => ({ url: entry.url, body: entry.body })),
    redaction: settings.redactBeforeSending
      ? prepared.reduce<RedactionCounts>(
          (total, entry) => ({
            IBAN: total.IBAN + (entry.redaction?.IBAN ?? 0),
            ACCOUNT: total.ACCOUNT + (entry.redaction?.ACCOUNT ?? 0),
            NAME: total.NAME + (entry.redaction?.NAME ?? 0),
          }),
          { IBAN: 0, ACCOUNT: 0, NAME: 0 },
        )
      : null,
  };
}
