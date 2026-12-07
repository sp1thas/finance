import { describe, expect, it } from "vitest";
import { groupDuplicates, type DuplicateCandidate } from "@/lib/dedup";

function row(input: Partial<DuplicateCandidate> & { id: string }): DuplicateCandidate {
  return {
    accountId: "eurobank-trexon-alex",
    postedAt: "2025-09-02",
    amountCents: -4520,
    description: "ΑΓΟΡΑ ΜΕ ΚΑΡΤΑ AB VASILOPOULOS",
    categoryPath: null,
    status: "uncategorized",
    createdAt: "2026-11-17T10:00:00.000Z",
    ...input,
  };
}

describe("duplicate grouping", () => {
  it("groups rows with the same account, day and amount", () => {
    const groups = groupDuplicates([
      row({ id: "a" }),
      row({ id: "b", description: "AB VASILOPOULOS ΠΕΙΡΑΙΑΣ" }),
      row({ id: "c", amountCents: -999 }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].rows.map((entry) => entry.id).sort()).toEqual(["a", "b"]);
    expect(groups[0].identicalText).toBe(false);
  });

  it("flags identical text", () => {
    const groups = groupDuplicates([row({ id: "a" }), row({ id: "b" })]);
    expect(groups[0].identicalText).toBe(true);
  });

  it("keeps amounts and accounts apart", () => {
    expect(groupDuplicates([row({ id: "a" }), row({ id: "b", amountCents: -4521 })])).toHaveLength(0);
    expect(
      groupDuplicates([row({ id: "a" }), row({ id: "b", accountId: "revolut-trexon-alex" })]),
    ).toHaveLength(0);
  });

  it("keeps a categorised row even when the other one is approved", () => {
    const groups = groupDuplicates([
      row({ id: "approved-bare", status: "approved", createdAt: "2026-11-17T10:00:00.000Z" }),
      row({ id: "categorised", categoryPath: "Expenses:Food:Food:Cereals:Bread-and-bakery" }),
    ]);
    expect(groups[0].keepId).toBe("categorised");
  });

  it("prefers an approved, categorised row as the keeper", () => {
    const groups = groupDuplicates([
      row({ id: "bare" }),
      row({
        id: "worked",
        status: "approved",
        categoryPath: "Expenses:Food:Food:Ready-made-food:Supermarket",
        createdAt: "2026-11-18T10:00:00.000Z",
      }),
    ]);
    expect(groups[0].keepId).toBe("worked");
  });

  it("falls back to the oldest row when nothing is categorised", () => {
    const groups = groupDuplicates([
      row({ id: "newer", createdAt: "2026-11-18T10:00:00.000Z" }),
      row({ id: "older", createdAt: "2026-11-17T10:00:00.000Z" }),
    ]);
    expect(groups[0].keepId).toBe("older");
  });

  it("sorts the largest groups first", () => {
    const groups = groupDuplicates([
      row({ id: "a" }),
      row({ id: "b" }),
      row({ id: "c", postedAt: "2025-09-03", description: "three" }),
      row({ id: "d", postedAt: "2025-09-03", description: "three" }),
      row({ id: "e", postedAt: "2025-09-03", description: "three" }),
    ]);
    expect(groups[0].rows).toHaveLength(3);
    expect(groups[1].rows).toHaveLength(2);
  });
});
