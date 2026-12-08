import { beforeAll, describe, expect, it } from "vitest";
import { useTempHome } from "./helpers";

type Mods = {
  db: ReturnType<typeof import("@/db").getDb>;
  schema: typeof import("@/db/schema");
  reports: typeof import("@/lib/server/reports");
  summary: typeof import("@/lib/reports/summary");
  analytics: typeof import("@/lib/server/analytics");
  aggregate: typeof import("@/lib/analytics/aggregate");
  context: typeof import("@/lib/server/context");
};
let m: Mods;

const GROCER = "Expenses:Food:Food:Ready-made-food:Supermarket";
const CAFE = "Expenses:Restaurants";
const CASH = "Expenses:Excluded:Cash";
const TRANSFER = "Equity:Internal-transfer:Account-transfer";

beforeAll(async () => {
  useTempHome("reports");
  m = {
    db: (await import("@/db")).getDb(),
    schema: await import("@/db/schema"),
    reports: await import("@/lib/server/reports"),
    summary: await import("@/lib/reports/summary"),
    analytics: await import("@/lib/server/analytics"),
    aggregate: await import("@/lib/analytics/aggregate"),
    context: await import("@/lib/server/context"),
  };
  const now = new Date().toISOString();
  m.db.insert(m.schema.accounts).values([
    { id: "chk", org: "Example Bank", person: "Demo Person", type: "checking", currency: "EUR", createdAt: now },
    { id: "sav", org: "Example Bank", person: "Demo Person", type: "savings", currency: "EUR", createdAt: now },
  ]).run();
  m.db.insert(m.schema.transfers).values({ id: "tr1", debitTransactionId: "t-out", creditTransactionId: "t-in", createdAt: now }).run();

  const rows: [string, string, string, number, string | null, string | null][] = [
    ["sal1", "chk", "2026-01-31", 250_000, "Income:Salary:Net-salary", null],
    ["g1", "chk", "2026-01-05", -12_000, GROCER, null],
    ["g2", "chk", "2026-01-20", -8_000, GROCER, null],
    ["c1", "chk", "2026-01-21", -2_500, CAFE, null],
    ["cash", "chk", "2026-01-22", -10_000, CASH, null],
    ["u1", "chk", "2026-01-23", -1_500, null, null],
    ["t-out", "chk", "2026-01-25", -50_000, TRANSFER, "tr1"],
    ["t-in", "sav", "2026-01-25", 50_000, TRANSFER, "tr1"],
    ["sal2", "chk", "2026-02-28", 250_000, "Income:Salary:Net-salary", null],
    ["g3", "chk", "2026-02-10", -30_000, GROCER, null],
    ["c2", "chk", "2026-03-02", -4_000, CAFE, null],
    ["old", "chk", "2025-12-30", -7_000, GROCER, null],
  ];
  m.db.insert(m.schema.transactions).values(
    rows.map(([id, accountId, postedAt, amountCents, categoryPath, transferId]) => ({
      id,
      accountId,
      postedAt,
      amountCents,
      categoryPath,
      transferId,
      fingerprint: `fp-${id}`,
      similarityKey: `sk-${id}`,
      description: `ROW ${id}`,
      vendor: id.startsWith("g") ? "Corner Grocer" : null,
      status: categoryPath ? "approved" : "uncategorized",
      createdAt: now,
      updatedAt: now,
    })),
  ).run();
  m.context.upsertBudget("Expenses:Food", 15_000);
  m.context.upsertBudget(CAFE, 5_000);
});

/** What the Analytics page computes for a range with its default options. */
function analyticsTotals(from: string, to: string) {
  const { previousFrom } = m.aggregate.previousRange(from, to);
  const rows = m.analytics.loadAnalyticsRows({ from, to, previousFrom, type: "all" });
  return m.aggregate.aggregate(rows, {
    from,
    to,
    previousFrom,
    granularity: "month",
    depth: "class",
    stackBy: "category",
    scope: "all",
    consumptionOnly: false,
  }).totals;
}

describe("monthly report", () => {
  it("reconciles with Analytics and leaves internal transfers out", () => {
    const report = m.reports.loadReport({ kind: "month", month: "2026-01" }, "2026-12-08");
    const totals = analyticsTotals("2026-01-01", "2026-01-31");
    expect(report.analytics.totals.spendCents).toBe(totals.spendCents);
    expect(report.analytics.totals.incomeCents).toBe(totals.incomeCents);
    expect(report.analytics.totals.netCents).toBe(totals.netCents);
    expect(report.analytics.totals.count).toBe(totals.count);

    expect(report.analytics.totals.spendCents).toBe(34_000);
    expect(report.analytics.totals.incomeCents).toBe(250_000);
    expect(report.analytics.totals.internalTransferCents).toBe(50_000);
    expect(report.consumptionCents).toBe(24_000);
    const weekly = report.analytics.buckets.reduce((total, bucket) => total + bucket.spendCents, 0);
    expect(weekly).toBe(34_000);
  });

  it("matches the Context budget screen for the same month", () => {
    const report = m.reports.loadReport({ kind: "month", month: "2026-01" }, "2026-12-08");
    const status = m.context.budgetStatus("2026-01");
    expect(report.budget.months).toBe(1);
    expect(report.budget.spentCents).toBe(status.totalSpentCents);
    expect(report.budget.capCents).toBe(status.totalCapCents);
    const food = report.budget.lines.find((line) => line.categoryPath === "Expenses:Food")!;
    expect(food).toMatchObject({ capCents: 15_000, spentCents: 20_000, remainingCents: -5_000, over: true });
  });
});

describe("annual report", () => {
  it("adds its months up to the year and to the Analytics total", () => {
    const report = m.reports.loadReport({ kind: "year", year: 2026 }, "2027-01-15");
    expect(report.range).toMatchObject({ from: "2026-01-01", to: "2026-12-31", partial: false });
    expect(report.analytics.buckets).toHaveLength(12);
    const totals = analyticsTotals("2026-01-01", "2026-12-31");
    expect(report.analytics.totals.spendCents).toBe(totals.spendCents);
    expect(report.analytics.totals.incomeCents).toBe(totals.incomeCents);
    const monthly = report.analytics.buckets.reduce((total, bucket) => total + bucket.spendCents, 0);
    expect(monthly).toBe(report.analytics.totals.spendCents);
    expect(report.analytics.totals.spendCents).toBe(68_000);

    const months = ["2026-01", "2026-02", "2026-03"].map((month) =>
      m.reports.loadReport({ kind: "month", month }, "2027-01-15").analytics.totals.spendCents,
    );
    expect(months.reduce((a, b) => a + b, 0)).toBe(68_000);
  });

  it("scales budget caps by the months covered and sums the monthly actuals", () => {
    const full = m.reports.loadReport({ kind: "year", year: 2026 }, "2027-01-15");
    expect(full.budget.months).toBe(12);
    const food = full.budget.lines.find((line) => line.categoryPath === "Expenses:Food")!;
    expect(food).toMatchObject({ capCents: 180_000, spentCents: 50_000, over: false });
    const perMonth = ["2026-01", "2026-02", "2026-03"].reduce(
      (total, month) => total + m.context.budgetStatus(month).totalSpentCents,
      0,
    );
    expect(full.budget.spentCents).toBe(perMonth);

    const running = m.reports.loadReport({ kind: "year", year: 2026 }, "2026-02-14");
    expect(running.range).toMatchObject({ to: "2026-02-14", partial: true, months: ["2026-01", "2026-02"] });
    expect(running.budget.capCents).toBe(2 * 20_000);
  });
});

describe("periods", () => {
  it("parses the query and falls back to the current month", () => {
    expect(m.reports.parsePeriod({ month: "2026-02" }, "2026-12-08")).toEqual({ kind: "month", month: "2026-02" });
    expect(m.reports.parsePeriod({ year: "2025" }, "2026-12-08")).toEqual({ kind: "year", year: 2025 });
    expect(m.reports.parsePeriod({ month: "2026-13", year: "x" }, "2026-12-08")).toEqual({ kind: "month", month: "2026-12" });
    expect(m.reports.parsePeriod({}, "2026-12-08")).toEqual({ kind: "month", month: "2026-12" });
  });

  it("labels and bounds months and years", () => {
    expect(m.summary.periodLabel({ kind: "month", month: "2026-02" })).toBe("February 2026");
    expect(m.summary.periodRange({ kind: "month", month: "2028-02" }, "2030-01-01")).toMatchObject({
      from: "2028-02-01",
      to: "2028-02-29",
      months: ["2028-02"],
      partial: false,
    });
    expect(m.summary.periodRange({ kind: "month", month: "2026-12" }, "2026-12-08")).toMatchObject({ to: "2026-12-08", partial: true });
    expect(m.summary.isMonth("2026-07")).toBe(true);
    expect(m.summary.isMonth("2026-7")).toBe(false);
  });

  it("reports an empty period without failing", () => {
    const report = m.reports.loadReport({ kind: "month", month: "2020-05" }, "2026-12-08");
    expect(report.analytics.totals.count).toBe(0);
    expect(report.budget.spentCents).toBe(0);
  });

  it("works without budgets", () => {
    const budget = m.summary.budgetVsActual([], [], ["2026-01"]);
    expect(budget).toEqual({ lines: [], capCents: 0, spentCents: 0, months: 1 });
  });
});
