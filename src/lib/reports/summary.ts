import {
  aggregate,
  previousRange,
  type AggregateOptions,
  type Analytics,
  type AnalyticsRow,
  type CategoryDepth,
  type Granularity,
} from "@/lib/analytics/aggregate";
import { budgetProgress, monthWindow, sumForPath } from "@/lib/context/budgets";

/**
 * Monthly and annual reports. Built on `aggregate`, with the analytics page's
 * default options, so every figure reconciles with Analytics for the same range.
 * Pure: the server layer loads the rows and budgets.
 */

export type Period = { kind: "month"; month: string } | { kind: "year"; year: number };

export type PeriodRange = {
  from: string;
  to: string;
  previousFrom: string;
  /** Months the budget caps apply to (whole months, the current one included). */
  months: string[];
  label: string;
  /** True when the period is still running and the range stops at today. */
  partial: boolean;
};

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function isMonth(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function periodLabel(period: Period): string {
  if (period.kind === "year") return String(period.year);
  const [year, month] = period.month.split("-").map(Number);
  return `${MONTH_NAMES[month - 1]} ${year}`;
}

export function periodRange(period: Period, today: string): PeriodRange {
  const todayIso = today.slice(0, 10);
  let from: string;
  let end: string;
  let months: string[];
  if (period.kind === "month") {
    ({ start: from, end } = monthWindow(period.month));
    months = [period.month];
  } else {
    from = `${period.year}-01-01`;
    end = `${period.year}-12-31`;
    months = Array.from({ length: 12 }, (_, index) => `${period.year}-${String(index + 1).padStart(2, "0")}`);
  }
  const partial = todayIso >= from && todayIso < end;
  const to = partial ? todayIso : end;
  if (partial) months = months.filter((month) => month <= todayIso.slice(0, 7));
  return { from, to, previousFrom: previousRange(from, to).previousFrom, months, label: periodLabel(period), partial };
}

/** The options Analytics uses by default, with the report's own range, granularity and depth. */
export function reportOptions(period: Period, range: PeriodRange): AggregateOptions {
  const granularity: Granularity = period.kind === "month" ? "week" : "month";
  const depth: CategoryDepth = period.kind === "month" ? "group" : "division";
  return {
    from: range.from,
    to: range.to,
    previousFrom: range.previousFrom,
    granularity,
    depth,
    stackBy: "category",
    scope: "all",
    consumptionOnly: false,
    seriesLimit: 6,
  };
}

export type BudgetInput = { categoryPath: string; label: string; monthlyCents: number };

export type BudgetLine = {
  categoryPath: string;
  label: string;
  capCents: number;
  spentCents: number;
  remainingCents: number;
  usedPct: number;
  over: boolean;
};

export type Report = {
  period: Period;
  range: PeriodRange;
  analytics: Analytics;
  /** Outflows that are consumption: total spend minus cash, loans, taxes and transfers to people. */
  consumptionCents: number;
  budget: { lines: BudgetLine[]; capCents: number; spentCents: number; months: number };
};

/**
 * Budget versus actual over the report's months. Each month uses the same
 * window and subtree sum as the Context budget screen; caps scale by the
 * number of months. Matched internal transfers are left out.
 */
export function budgetVsActual(rows: AnalyticsRow[], budgets: BudgetInput[], months: string[]): Report["budget"] {
  const spentByBudget = new Map<string, number>(budgets.map((budget) => [budget.categoryPath, 0]));
  for (const month of months) {
    const { start, end } = monthWindow(month);
    const spendByPath = new Map<string, number>();
    for (const row of rows) {
      if (row.transferId || row.amountCents >= 0 || !row.categoryPath) continue;
      if (row.postedAt < start || row.postedAt > end) continue;
      spendByPath.set(row.categoryPath, (spendByPath.get(row.categoryPath) ?? 0) - row.amountCents);
    }
    for (const budget of budgets) {
      spentByBudget.set(budget.categoryPath, spentByBudget.get(budget.categoryPath)! + sumForPath(spendByPath, budget.categoryPath));
    }
  }
  const lines = budgets.map((budget) => {
    const capCents = budget.monthlyCents * months.length;
    const spentCents = spentByBudget.get(budget.categoryPath) ?? 0;
    return { categoryPath: budget.categoryPath, label: budget.label, capCents, spentCents, ...budgetProgress(capCents, spentCents) };
  });
  return {
    lines,
    capCents: lines.reduce((total, line) => total + line.capCents, 0),
    spentCents: lines.reduce((total, line) => total + line.spentCents, 0),
    months: months.length,
  };
}

export function buildReport(rows: AnalyticsRow[], period: Period, budgets: BudgetInput[], today: string): Report {
  const range = periodRange(period, today);
  const analytics = aggregate(rows, reportOptions(period, range));
  const inRange = rows.filter((row) => row.postedAt >= range.from && row.postedAt <= range.to);
  return {
    period,
    range,
    analytics,
    consumptionCents: analytics.totals.spendCents - analytics.totals.excludedCents,
    budget: budgetVsActual(inRange, budgets, range.months),
  };
}
