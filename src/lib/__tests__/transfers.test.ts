import { describe, expect, it } from "vitest";
import { suggestTransfers, type TransferRow } from "@/lib/transfers/match";

function row(input: Partial<TransferRow> & { id: string; accountId: string; amountCents: number; postedAt: string }): TransferRow {
  return {
    accountLabel: input.accountId,
    currency: "EUR",
    description: input.description ?? "",
    vendor: null,
    status: "approved",
    transferId: null,
    ...input,
  } as TransferRow;
}

const OUT = row({
  id: "out",
  accountId: "eurobank-checking",
  amountCents: -50000,
  postedAt: "2025-09-10",
  description: "ΜΕΤΑΦΟΡΑ ΣΕ ΛΟΓΑΡΙΑΣΜΟ",
});

const IN = row({
  id: "in",
  accountId: "revolut-checking",
  amountCents: 50000,
  postedAt: "2025-09-10",
  description: "Transfer from bank",
});

describe("transfer matching", () => {
  it("pairs an outflow and an inflow across accounts", () => {
    const result = suggestTransfers([OUT, IN]);
    expect(result).toHaveLength(1);
    expect(result[0].debit.id).toBe("out");
    expect(result[0].credit.id).toBe("in");
    expect(result[0].score).toBeGreaterThanOrEqual(70);
    expect(result[0].reasons).toContain("same amount");
    expect(result[0].reasons).toContain("same day");
  });

  it("never pairs two rows in the same account", () => {
    const sibling = { ...IN, accountId: OUT.accountId };
    expect(suggestTransfers([OUT, sibling])).toHaveLength(0);
  });

  it("respects the date window", () => {
    const late = { ...IN, postedAt: "2025-09-14" };
    expect(suggestTransfers([OUT, late])).toHaveLength(0);
    const near = { ...IN, postedAt: "2025-09-12" };
    expect(suggestTransfers([OUT, near])).toHaveLength(1);
  });

  it("requires the same amount", () => {
    const short = { ...IN, amountCents: 49900 };
    expect(suggestTransfers([OUT, short])).toHaveLength(0);
  });

  it("never claims a leg twice", () => {
    const secondOut = { ...OUT, id: "out2" };
    const result = suggestTransfers([OUT, secondOut, IN]);
    expect(result).toHaveLength(1);
  });

  it("skips pairs the owner dismissed", () => {
    const dismissed = new Set(["out|in"]);
    expect(suggestTransfers([OUT, IN], { dismissed })).toHaveLength(0);
  });

  it("skips legs that are already matched", () => {
    expect(suggestTransfers([{ ...OUT, transferId: "t1" }, IN])).toHaveLength(0);
  });

  it("prefers the pair with transfer wording", () => {
    const quietOut = { ...OUT, id: "quiet-out", description: "POS 4411" };
    const quietIn = { ...IN, id: "quiet-in", description: "Credit" };
    const noisy = { ...IN, id: "noisy-in", description: "SEPA transfer" };
    const result = suggestTransfers([quietOut, OUT, quietIn, noisy]);
    expect(result[0].debit.id).toBe("out");
    expect(result[0].credit.id).toBe("noisy-in");
  });

  it("does not suggest pairs below the score floor", () => {
    const quietOut = { ...OUT, description: "POS 4411", postedAt: "2025-09-13" };
    const quietIn = { ...IN, description: "Credit", postedAt: "2025-09-10" };
    expect(suggestTransfers([quietOut, quietIn], { minScore: 60 })).toHaveLength(0);
    expect(suggestTransfers([quietOut, quietIn], { minScore: 50 })).toHaveLength(1);
  });
});
