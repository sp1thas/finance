import { describe, expect, it } from "vitest";
import { findRuleIssues, type RuleForDuplicates } from "@/lib/rules/duplicates";
import type { RuleMatcher } from "@/lib/rules/engine";

function rule(input: {
  id: string;
  prompt: string;
  matcher: RuleMatcher;
  category?: string;
  status?: string;
  hits?: number;
  createdAt?: string;
}): RuleForDuplicates {
  return {
    id: input.id,
    promptText: input.prompt,
    matcher: input.matcher,
    categoryPath: input.category ?? "Expenses:Food:Food:Ready-made-food:Supermarket",
    priority: 100,
    status: input.status ?? "approved",
    hitCount: input.hits ?? 0,
    createdAt: input.createdAt,
  };
}

const contains = (value: string, field: "vendor" | "description" = "vendor"): RuleMatcher => ({
  all: [{ field, op: "contains", value }],
  any: [],
});

describe("rule duplicate detection", () => {
  it("flags an identical matcher and category", () => {
    const findings = findRuleIssues([
      rule({ id: "a", prompt: "AB is groceries", matcher: contains("AB"), hits: 5 }),
      rule({ id: "b", prompt: "AB means supermarket", matcher: contains("AB"), hits: 56 }),
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ kind: "duplicate", keep: { id: "b" }, remove: { id: "a" } });
  });

  it("ignores matcher whitespace and case when comparing", () => {
    const findings = findRuleIssues([
      rule({ id: "a", prompt: "Wolt", matcher: contains("WOLT") }),
      rule({ id: "b", prompt: "wolt", matcher: contains("wolt") }),
    ]);
    expect(findings[0].kind).toBe("duplicate");
  });

  it("flags the same matcher pointing at different categories", () => {
    const findings = findRuleIssues([
      rule({ id: "a", prompt: "AB is groceries", matcher: contains("AB") }),
      rule({
        id: "b",
        prompt: "AB is takeaway",
        matcher: contains("AB"),
        category: "Expenses:Restaurants:Food-serving:Restaurants-cafes:Takeaway",
      }),
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0].kind).toBe("conflict");
    expect(findings[0].severity).toBe("high");
  });

  it("flags a narrower rule already covered by a broader one", () => {
    const findings = findRuleIssues([
      rule({ id: "wide", prompt: "Anything from Wolt", matcher: contains("WOLT") }),
      rule({ id: "narrow", prompt: "Wolt Athens", matcher: contains("WOLT ATHENS") }),
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ kind: "subsumed", keep: { id: "wide" }, remove: { id: "narrow" } });
  });

  it("does not touch an intentional override", () => {
    const findings = findRuleIssues([
      rule({ id: "wide", prompt: "Anything from Wolt", matcher: contains("WOLT") }),
      rule({
        id: "narrow",
        prompt: "Wolt Athens is a restaurant",
        matcher: contains("WOLT ATHENS"),
        category: "Expenses:Restaurants:Food-serving:Restaurants-cafes:Restaurant",
      }),
    ]);
    expect(findings).toHaveLength(0);
  });

  it("flags identical wording with different matchers but the same category", () => {
    const findings = findRuleIssues([
      rule({ id: "a", prompt: "Anything from Wolt is takeaway.", matcher: contains("WOLT") }),
      rule({ id: "b", prompt: "Anything from Wolt is takeaway", matcher: contains("WOLT ATHENS") }),
    ]);
    expect(findings[0]).toMatchObject({ kind: "duplicate", keep: { id: "a" }, remove: { id: "b" } });
  });

  it("ignores disabled rules and unrelated rules", () => {
    const findings = findRuleIssues([
      rule({ id: "a", prompt: "AB", matcher: contains("AB") }),
      rule({ id: "b", prompt: "AB old", matcher: contains("AB"), status: "disabled" }),
      rule({ id: "c", prompt: "Wolt", matcher: contains("WOLT") }),
    ]);
    expect(findings).toHaveLength(0);
  });

  it("compares every condition in multi-clause matchers", () => {
    const wide: RuleMatcher = {
      all: [
        { field: "vendor", op: "contains", value: "WOLT" },
        { field: "account", op: "contains", value: "eurobank" },
      ],
      any: [],
    };
    const narrow: RuleMatcher = {
      all: [
        { field: "vendor", op: "contains", value: "WOLT ATHENS" },
        { field: "account", op: "contains", value: "eurobank" },
      ],
      any: [],
    };
    const findings = findRuleIssues([
      rule({ id: "wide", prompt: "Wolt on Eurobank", matcher: wide }),
      rule({ id: "narrow", prompt: "Wolt Athens on Eurobank", matcher: narrow }),
    ]);
    expect(findings[0]).toMatchObject({ kind: "subsumed", remove: { id: "narrow" } });
  });

  it("leaves matchers with any-clauses to equality only", () => {
    const a: RuleMatcher = { all: [], any: [{ field: "vendor", op: "contains", value: "WOLT" }] };
    const b: RuleMatcher = { all: [], any: [{ field: "vendor", op: "contains", value: "WOLT ATHENS" }] };
    expect(findRuleIssues([rule({ id: "a", prompt: "a", matcher: a }), rule({ id: "b", prompt: "b", matcher: b })])).toHaveLength(0);
  });
});
