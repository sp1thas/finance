import { describe, expect, it } from "vitest";
import {
  aggregate,
  bucketKey,
  categoryKey,
  enumerateBuckets,
  isoWeek,
  parseIso,
  previousRange,
  type AnalyticsRow,
} from "@/lib/analytics/aggregate";

function row(input: {
  postedAt: string;
  amountCents: number;
  categoryPath?: string | null;
  status?: string;
  vendor?: string | null;
  accountId?: string;
  person?: string;
  transferId?: string | null;
}): AnalyticsRow {
  return {
    id: `${input.postedAt}-${input.amountCents}-${input.categoryPath ?? "none"}-${input.status ?? "approved"}`,
    postedAt: input.postedAt,
    amountCents: input.amountCents,
    currency: "EUR",
    categoryPath: input.categoryPath ?? null,
    status: input.status ?? "approved",
    vendor: input.vendor ?? null,
    counterparty: null,
    transferId: input.transferId ?? null,
    accountId: input.accountId ?? "eurobank-trexon-alex",
    accountLabel: "Eurobank · alex · trexon",
    org: "Eurobank",
    person: input.person ?? "alex",
  };
}

const OPTIONS = {
  from: "2025-09-01",
  to: "2025-09-30",
  previousFrom: "2025-08-02",
  granularity: "month" as const,
  depth: "division" as const,
  stackBy: "category" as const,
  scope: "all" as const,
  consumptionOnly: false,
};

describe("buckets", () => {
  it("keys days, weeks, months, quarters and years", () => {
    expect(bucketKey("2025-09-02", "day")).toBe("2025-09-02");
    expect(bucketKey("2025-09-02", "week")).toBe("2025-W36");
    expect(bucketKey("2025-12-29", "week")).toBe("2026-W01");
    expect(bucketKey("2025-09-02", "month")).toBe("2025-09");
    expect(bucketKey("2025-09-02", "quarter")).toBe("2025-Q3");
    expect(bucketKey("2025-09-02", "year")).toBe("2025");
  });

  it("computes ISO weeks", () => {
    expect(isoWeek(parseIso("2025-01-01"))).toEqual({ year: 2025, week: 1 });
    expect(isoWeek(parseIso("2025-12-29"))).toEqual({ year: 2026, week: 1 });
  });

  it("fills empty periods instead of skipping them", () => {
    const buckets = enumerateBuckets("2025-09-02", "2025-11-15", "month");
    expect(buckets.map((bucket) => bucket.key)).toEqual(["2025-09", "2025-10", "2025-11"]);
    expect(buckets[0].start).toBe("2025-09-01");
    expect(buckets[2].end).toBe("2025-11-30");
  });

  it("covers a single day without spilling", () => {
    const buckets = enumerateBuckets("2025-09-02", "2025-09-02", "day");
    expect(buckets).toHaveLength(1);
    expect(buckets[0]).toMatchObject({ key: "2025-09-02", start: "2025-09-02", end: "2025-09-02" });
  });

  it("derives the previous equal-length window", () => {
    expect(previousRange("2025-09-01", "2025-09-30")).toEqual({
      previousFrom: "2025-08-02",
      previousTo: "2025-08-31",
    });
  });
});

describe("category depth", () => {
  const path = "Expenses:Food:Food:Cereals:Bread-and-bakery";

  it("rolls up to the requested level", () => {
    expect(categoryKey(path, "division")).toBe("Expenses:Food");
    expect(categoryKey(path, "group")).toBe("Expenses:Food:Food");
    expect(categoryKey(path, "class")).toBe("Expenses:Food:Food:Cereals");
    expect(categoryKey(path, "leaf")).toBe(path);
  });

  it("keeps short paths intact", () => {
    expect(categoryKey("Income:Salary", "class")).toBe("Income:Salary");
    expect(categoryKey("Expenses:Excluded:Cash", "leaf")).toBe("Expenses:Excluded:Cash");
  });
});

describe("aggregate", () => {
  const rows = [
    row({ postedAt: "2025-09-02", amountCents: -1000, categoryPath: "Expenses:Food:Food:Cereals:Bread", vendor: "Olyra" }),
    row({ postedAt: "2025-09-03", amountCents: -2000, categoryPath: "Expenses:Food:Food:Cereals:Bread", vendor: "Olyra" }),
    row({ postedAt: "2025-09-03", amountCents: -500, categoryPath: null, vendor: "Mystery" }),
    row({ postedAt: "2025-09-04", amountCents: 100000, categoryPath: "Income:Salary" }),
    row({ postedAt: "2025-09-05", amountCents: -5000, categoryPath: "Expenses:Excluded:Cash", vendor: "ATM" }),
    row({ postedAt: "2025-08-20", amountCents: -700, categoryPath: "Expenses:Food:Food:Cereals:Bread" }),
  ];

  it("counts all outflows, including excluded and uncategorised", () => {
    const result = aggregate(rows, OPTIONS);
    expect(result.totals.spendCents).toBe(8500);
    expect(result.totals.incomeCents).toBe(100000);
    expect(result.totals.netCents).toBe(91500);
    expect(result.totals.uncategorizedCents).toBe(500);
    expect(result.totals.uncategorizedCount).toBe(1);
    expect(result.totals.excludedCents).toBe(5000);
    expect(result.totals.coverage).toBeCloseTo(8000 / 8500);
    expect(result.totals.count).toBe(5);
  });

  it("excludes non-consumption when asked, without hiding it", () => {
    const result = aggregate(rows, { ...OPTIONS, consumptionOnly: true });
    expect(result.totals.spendCents).toBe(3500);
    expect(result.totals.excludedCents).toBe(5000);
    expect(result.categories.map((slice) => slice.label)).not.toContain("Excluded");
  });

  it("treats the 00 non-consumption division like Excluded", () => {
    const withTax = [
      ...rows,
      row({ postedAt: "2025-09-06", amountCents: -100, categoryPath: "Expenses:Non-Consumption:Direct-Taxes" }),
    ];
    expect(aggregate(withTax, OPTIONS).totals.spendCents).toBe(8600);
    const consumption = aggregate(withTax, { ...OPTIONS, consumptionOnly: true });
    expect(consumption.totals.spendCents).toBe(3500);
    expect(consumption.totals.excludedCents).toBe(5100);
  });

  it("keeps uncategorised first in the breakdown and as its own series", () => {
    const result = aggregate(rows, OPTIONS);
    expect(result.categories[0]).toMatchObject({ key: "__uncategorized", label: "Uncategorised", amountCents: 500 });
    expect(result.categories.map((slice) => slice.label)).toEqual(["Uncategorised", "Excluded", "Food"]);
    expect(result.series.map((entry) => entry.key)).toEqual([
      "Expenses:Excluded",
      "Expenses:Food",
      "__uncategorized",
    ]);
    expect(result.buckets[0].series).toMatchObject({
      "Expenses:Food": 3000,
      "Expenses:Excluded": 5000,
      __uncategorized: 500,
    });
  });

  it("drops suggestions when the scope is settled", () => {
    const withSuggestion = [...rows, row({ postedAt: "2025-09-06", amountCents: -900, status: "suggested" })];
    expect(aggregate(withSuggestion, OPTIONS).totals.spendCents).toBe(9400);
    expect(aggregate(withSuggestion, { ...OPTIONS, scope: "settled" }).totals.spendCents).toBe(8500);
  });

  it("never counts matched transfer legs as spend or income", () => {
    const withTransfer = [
      ...rows,
      row({ postedAt: "2025-09-08", amountCents: -30000, accountId: "eurobank-trexon-alex", transferId: "t1" }),
      row({ postedAt: "2025-09-08", amountCents: 30000, accountId: "revolut-trexon-alex", transferId: "t1" }),
    ];
    const result = aggregate(withTransfer, OPTIONS);
    expect(result.totals.spendCents).toBe(8500);
    expect(result.totals.incomeCents).toBe(100000);
    expect(result.totals.internalTransferCount).toBe(2);
    expect(result.totals.internalTransferCents).toBe(30000);
    expect(result.totals.count).toBe(5);
  });

  it("compares against the previous window", () => {
    const result = aggregate(rows, OPTIONS);
    expect(result.previous.spendCents).toBe(700);
    expect(result.previous.count).toBe(1);
  });

  it("stacks by account and keeps labels", () => {
    const result = aggregate(rows, { ...OPTIONS, stackBy: "account" });
    expect(result.series[0].label).toBe("Eurobank · alex · trexon");
  });

  it("caps the stack at the top series plus Other", () => {
    const many = Array.from({ length: 10 }, (_, index) =>
      row({
        postedAt: "2025-09-10",
        amountCents: -(index + 1) * 100,
        categoryPath: `Expenses:Cat${index}:Group:Class:Leaf`,
      }),
    );
    const result = aggregate(many, { ...OPTIONS, seriesLimit: 3 });
    const keys = result.series.map((entry) => entry.key);
    expect(keys).toHaveLength(4);
    expect(keys[3]).toBe("__other");
    const bucketTotal = Object.values(result.buckets[0].series).reduce((sum, value) => sum + value, 0);
    expect(bucketTotal).toBe(result.totals.spendCents);
  });

  it("ranks merchants and shares", () => {
    const result = aggregate(rows, OPTIONS);
    expect(result.merchants[0]).toMatchObject({ vendor: "ATM", count: 1, totalCents: 5000 });
    const olyra = result.merchants.find((merchant) => merchant.vendor === "Olyra");
    expect(olyra).toMatchObject({ count: 2, totalCents: 3000 });
    expect(olyra?.share).toBeCloseTo(3000 / 8500);
  });
});
