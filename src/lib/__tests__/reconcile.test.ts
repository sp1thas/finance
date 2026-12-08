import { describe, expect, it } from "vitest";
import { centsToInput, parseCentsInput } from "@/lib/format";
import { balancesFromRows, reconcileAccount, type StatementBalanceInput } from "@/lib/reconcile";

function statement(overrides: Partial<StatementBalanceInput> & { id: string }): StatementBalanceInput {
  return {
    periodStart: "2026-03-01",
    periodEnd: "2026-03-31",
    openingCents: null,
    closingCents: null,
    movementCents: 0,
    importedAt: null,
    ...overrides,
  };
}

describe("balancesFromRows", () => {
  it("reads balances from a file listed oldest first", () => {
    expect(
      balancesFromRows([
        { amountCents: -2340, balanceCents: 97660 },
        { amountCents: 150000, balanceCents: 247660 },
        { amountCents: -660, balanceCents: 247000 },
      ]),
    ).toEqual({ openingCents: 100000, closingCents: 247000 });
  });

  it("reads balances from a file listed newest first", () => {
    expect(
      balancesFromRows([
        { amountCents: -660, balanceCents: 247000 },
        { amountCents: 150000, balanceCents: 247660 },
        { amountCents: -2340, balanceCents: 97660 },
      ]),
    ).toEqual({ openingCents: 100000, closingCents: 247000 });
  });

  it("reads a one-row statement", () => {
    expect(balancesFromRows([{ amountCents: -500, balanceCents: 9500 }])).toEqual({
      openingCents: 10000,
      closingCents: 9500,
    });
  });

  it("gives up on inconsistent, missing or empty balances", () => {
    expect(
      balancesFromRows([
        { amountCents: -100, balanceCents: 900 },
        { amountCents: -100, balanceCents: 750 },
      ]),
    ).toBeNull();
    expect(
      balancesFromRows([
        { amountCents: -100, balanceCents: 900 },
        { amountCents: -100, balanceCents: null },
      ]),
    ).toBeNull();
    expect(balancesFromRows([])).toBeNull();
  });
});

describe("reconcileAccount", () => {
  it("passes a statement whose transactions add up to its balance change", () => {
    const result = reconcileAccount([
      statement({ id: "a", openingCents: 100000, closingCents: 90000, movementCents: -10000 }),
    ]);
    expect(result.statements[0]).toMatchObject({
      status: "ok",
      expectedChangeCents: -10000,
      differenceCents: 0,
      runningBalanceCents: 90000,
    });
    expect(result).toMatchObject({ mismatches: 0, gaps: 0, balanceCents: 90000, balanceDate: "2026-03-31" });
  });

  it("flags a statement whose transactions do not add up to its balance change", () => {
    const result = reconcileAccount([
      statement({ id: "a", openingCents: 100000, closingCents: 90000, movementCents: -7000 }),
    ]);
    expect(result.statements[0]).toMatchObject({ status: "mismatch", differenceCents: 3000 });
    expect(result.mismatches).toBe(1);
  });

  it("flags a gap between one closing balance and the next opening balance", () => {
    const result = reconcileAccount([
      statement({
        id: "april",
        periodStart: "2026-04-01",
        periodEnd: "2026-04-30",
        openingCents: 91000,
        closingCents: 95000,
        movementCents: 4000,
      }),
      statement({ id: "march", openingCents: 100000, closingCents: 90000, movementCents: -10000 }),
    ]);
    expect(result.statements.map((s) => s.id)).toEqual(["march", "april"]);
    expect(result.statements[1]).toMatchObject({ status: "ok", gapCents: 1000, overlapsPrevious: false });
    expect(result).toMatchObject({ gaps: 1, mismatches: 0, balanceCents: 95000, balanceDate: "2026-04-30" });
  });

  it("chains statements that touch on the same day without a gap", () => {
    const result = reconcileAccount([
      statement({ id: "a", periodEnd: "2026-03-15", openingCents: 1000, closingCents: 2000, movementCents: 1000 }),
      statement({ id: "b", periodStart: "2026-03-15", openingCents: 2000, closingCents: 1500, movementCents: -500 }),
    ]);
    expect(result.statements[1]).toMatchObject({ gapCents: 0, overlapsPrevious: false });
    expect(result.gaps).toBe(0);
  });

  it("does not compare balances of statements whose dates overlap", () => {
    const result = reconcileAccount([
      statement({ id: "a", openingCents: 1000, closingCents: 2000, movementCents: 1000 }),
      statement({
        id: "b",
        periodStart: "2026-03-20",
        periodEnd: "2026-04-10",
        openingCents: 5000,
        closingCents: 5500,
        movementCents: 500,
      }),
    ]);
    expect(result.statements[1]).toMatchObject({ overlapsPrevious: true, gapCents: null, status: "ok" });
    expect(result.gaps).toBe(0);
  });

  it("carries the running balance through statements without balances", () => {
    const result = reconcileAccount([
      statement({ id: "a", openingCents: 1000, closingCents: 2000, movementCents: 1000 }),
      statement({ id: "b", periodStart: "2026-04-01", periodEnd: "2026-04-30", movementCents: -300 }),
      statement({ id: "c", periodStart: "2026-05-01", periodEnd: "2026-05-31", openingCents: 1700, movementCents: 50 }),
    ]);
    expect(result.statements.map((s) => [s.status, s.runningBalanceCents, s.gapCents])).toEqual([
      ["ok", 2000, null],
      ["incomplete", 1700, null],
      ["incomplete", 1750, 0],
    ]);
    expect(result.balanceCents).toBe(1750);
  });

  it("orders statements with the same dates by import time and skips statements without rows", () => {
    const result = reconcileAccount([
      statement({ id: "later", importedAt: "2026-04-02T00:00:00Z" }),
      statement({ id: "earlier", importedAt: "2026-04-01T00:00:00Z" }),
      statement({ id: "empty", periodStart: null, periodEnd: null }),
    ]);
    expect(result.statements.map((s) => s.id)).toEqual(["earlier", "later"]);
    expect(result).toMatchObject({ balanceCents: null, balanceDate: null });
  });
});

describe("cents input", () => {
  it("reads typed amounts into integer cents", () => {
    expect(parseCentsInput("1234.56")).toBe(123456);
    expect(parseCentsInput("1 234,5")).toBe(123450);
    expect(parseCentsInput("-12,50")).toBe(-1250);
    expect(parseCentsInput("−12")).toBe(-1200);
    expect(parseCentsInput("+0.07")).toBe(7);
    expect(parseCentsInput("  ")).toBeNull();
    expect(parseCentsInput("1.234,56")).toBeUndefined();
    expect(parseCentsInput("12.345")).toBeUndefined();
    expect(parseCentsInput("abc")).toBeUndefined();
  });

  it("writes cents back as an editable amount", () => {
    expect(centsToInput(123456)).toBe("1234.56");
    expect(centsToInput(-5)).toBe("-0.05");
    expect(centsToInput(null)).toBe("");
    expect(parseCentsInput(centsToInput(-987654))).toBe(-987654);
  });
});
