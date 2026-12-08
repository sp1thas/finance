import { and, gte, isNotNull, sum } from "drizzle-orm";
import { getDb } from "@/db";
import { llmCalls } from "@/db/schema";
import { getSettings } from "@/lib/settings";

/**
 * The monthly spend cap.
 *
 * The month is the calendar month in UTC, matching the ISO timestamps in
 * `llm_calls`. Only known costs count: a call whose cost is unknown (a local
 * endpoint, or a model without published pricing) adds nothing to the month,
 * and is never blocked for its own unknown cost. The cap is checked before
 * every request, retries included: a request is refused when the month has
 * already reached the cap, or when its estimated upper-bound cost would take
 * the month past it.
 */
export type BudgetCheck = {
  capUsd: number | null;
  spentUsd: number;
  /** Upper-bound estimate of the request being checked; null when unknown. */
  estimateUsd: number | null;
  blocked: boolean;
  message: string;
};

export function monthStart(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

export function monthToDateSpendUsd(now = new Date()): number {
  const row = getDb()
    .select({ total: sum(llmCalls.costUsd) })
    .from(llmCalls)
    .where(and(gte(llmCalls.createdAt, monthStart(now)), isNotNull(llmCalls.costUsd)))
    .get();
  return Number(row?.total ?? 0);
}

const usd = (value: number) => `$${value.toFixed(value < 1 ? 4 : 2)}`;

export function checkBudget(estimateUsd: number | null, now = new Date()): BudgetCheck {
  const capUsd = getSettings().monthlySpendCapUsd;
  const spentUsd = monthToDateSpendUsd(now);
  const base = { capUsd, spentUsd, estimateUsd };
  if (capUsd === null) return { ...base, blocked: false, message: "" };
  const month = now.toLocaleString("en", { month: "long", year: "numeric", timeZone: "UTC" });
  if (spentUsd >= capUsd) {
    return {
      ...base,
      blocked: true,
      message: `Monthly AI spend cap reached: ${usd(spentUsd)} of ${usd(capUsd)} spent in ${month}. No model call was made. Raise or clear the cap in Settings to continue.`,
    };
  }
  if (estimateUsd !== null && spentUsd + estimateUsd > capUsd) {
    return {
      ...base,
      blocked: true,
      message: `This call could cost up to ${usd(estimateUsd)}, which would take ${month} past the ${usd(capUsd)} cap (${usd(spentUsd)} spent). No model call was made. Raise or clear the cap in Settings, or pick a smaller batch.`,
    };
  }
  return { ...base, blocked: false, message: "" };
}
