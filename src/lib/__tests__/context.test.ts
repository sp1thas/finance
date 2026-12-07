import { describe, expect, it } from "vitest";
import { budgetProgress, currentMonth, monthWindow, sumForPath } from "@/lib/context/budgets";

describe("budget windows", () => {
  it("covers a full month", () => {
    expect(monthWindow("2025-09")).toEqual({ start: "2025-09-01", end: "2025-09-30" });
    expect(monthWindow("2026-02")).toEqual({ start: "2026-02-01", end: "2026-02-28" });
  });

  it("handles a leap February", () => {
    expect(monthWindow("2028-02")).toEqual({ start: "2028-02-01", end: "2028-02-29" });
  });

  it("closes the year correctly", () => {
    expect(monthWindow("2025-12")).toEqual({ start: "2025-12-01", end: "2025-12-31" });
  });

  it("reads the month from an ISO timestamp", () => {
    expect(currentMonth("2026-11-18T10:00:00.000Z")).toBe("2026-11");
  });
});

describe("budget progress", () => {
  it("reports what is left", () => {
    expect(budgetProgress(50_000, 32_000)).toMatchObject({
      remainingCents: 18_000,
      over: false,
    });
    expect(budgetProgress(50_000, 32_000).usedPct).toBeCloseTo(0.64);
  });

  it("flags an overspend with a negative remainder", () => {
    const result = budgetProgress(10_000, 12_500);
    expect(result.over).toBe(true);
    expect(result.remainingCents).toBe(-2_500);
  });

  it("does not divide by a zero cap", () => {
    expect(budgetProgress(0, 1_000).usedPct).toBe(0);
  });
});

describe("category subtree sums", () => {
  const spend = new Map([
    ["Expenses:Food:Food:Ready-made-food:Supermarket", 3_000],
    ["Expenses:Food:Food:Cereals:Bread-and-bakery", 500],
    ["Expenses:Transport:Personal-transport-operation:Fuels", 4_000],
  ]);

  it("includes children of the capped category", () => {
    expect(sumForPath(spend, "Expenses:Food")).toBe(3_500);
    expect(sumForPath(spend, "Expenses:Food:Food:Ready-made-food")).toBe(3_000);
  });

  it("does not match a sibling that merely shares a prefix", () => {
    expect(sumForPath(spend, "Expenses:Transport")).toBe(4_000);
    expect(sumForPath(spend, "Expenses:Foodstuff")).toBe(0);
  });
});
