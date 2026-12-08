import { buildReport, periodRange, type Period, type Report } from "@/lib/reports/summary";
import { loadAnalyticsRows } from "./analytics";
import { loadBudgets } from "./context";

/** A monthly or annual report from the ledger, over the same rows Analytics reads. */
export function loadReport(period: Period, today: string = new Date().toISOString().slice(0, 10)): Report {
  const range = periodRange(period, today);
  const rows = loadAnalyticsRows({ from: range.from, to: range.to, previousFrom: range.previousFrom });
  return buildReport(rows, period, loadBudgets(), today);
}

/** Reads `?month=YYYY-MM` or `?year=YYYY`; defaults to the current month. */
export function parsePeriod(params: Record<string, string | string[] | undefined>, today: string): Period {
  const month = typeof params.month === "string" ? params.month : "";
  const year = typeof params.year === "string" ? Number(params.year) : NaN;
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { kind: "month", month };
  if (Number.isInteger(year) && year >= 1970 && year <= 9999) return { kind: "year", year };
  return { kind: "month", month: today.slice(0, 7) };
}
