import { count, gte, sql, sum } from "drizzle-orm";
import { getDb } from "@/db";
import { llmCalls } from "@/db/schema";
import { monthStart } from "@/lib/ai/budget";
import { getSettings } from "@/lib/settings";

export type TaskUsage = {
  task: string;
  calls: number;
  failed: number;
  promptTokens: number;
  completionTokens: number;
  /** Sum of known costs in USD. */
  costUsd: number;
  /** Calls whose cost is unknown (local endpoint, model without pricing). */
  unknownCostCalls: number;
};

export type UsageSummary = {
  allTime: TaskUsage[];
  thisMonth: TaskUsage[];
  monthStart: string;
  monthToDateUsd: number;
  capUsd: number | null;
};

function byTask(since?: string): TaskUsage[] {
  const db = getDb();
  const query = db
    .select({
      task: llmCalls.task,
      calls: count(),
      failed: sql<number>`sum(case when ${llmCalls.ok} then 0 else 1 end)`,
      promptTokens: sum(llmCalls.promptTokens),
      completionTokens: sum(llmCalls.completionTokens),
      costUsd: sum(llmCalls.costUsd),
      unknownCostCalls: sql<number>`sum(case when ${llmCalls.costUsd} is null then 1 else 0 end)`,
    })
    .from(llmCalls);
  const rows = (since ? query.where(gte(llmCalls.createdAt, since)) : query).groupBy(llmCalls.task).orderBy(llmCalls.task).all();
  return rows.map((row) => ({
    task: row.task,
    calls: Number(row.calls),
    failed: Number(row.failed ?? 0),
    promptTokens: Number(row.promptTokens ?? 0),
    completionTokens: Number(row.completionTokens ?? 0),
    costUsd: Number(row.costUsd ?? 0),
    unknownCostCalls: Number(row.unknownCostCalls ?? 0),
  }));
}

/** Per-task totals straight from `llm_calls`, all time and for the current UTC month. */
export function usageSummary(now = new Date()): UsageSummary {
  const start = monthStart(now);
  const thisMonth = byTask(start);
  return {
    allTime: byTask(),
    thisMonth,
    monthStart: start,
    monthToDateUsd: thisMonth.reduce((total, row) => total + row.costUsd, 0),
    capUsd: getSettings().monthlySpendCapUsd,
  };
}
