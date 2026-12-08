import { describe, expect, it } from "vitest";
import {
  conditionMatches,
  describeCondition,
  describeMatcher,
  firstMatchingRule,
  matcherMatches,
  orderRules,
  ruleMatcherSchema,
  specificity,
  testMatcher,
  type RuleCondition,
  type RuleMatcher,
  type RuleTarget,
} from "@/lib/rules/engine";
import { clusterProposal, localRuleProposal } from "@/lib/rules/propose";

const coffee: RuleTarget = {
  id: "t1",
  description: "CARD PAYMENT SAMPLE CAFE 0042",
  counterparty: "Sample Cafe",
  vendor: "sample cafe",
  accountId: "checking",
  amountCents: -450,
  categoryPath: "Expenses:Restaurants",
};
const salary: RuleTarget = {
  id: "t2",
  description: "ACME PAYROLL JANUARY",
  counterparty: null,
  vendor: null,
  accountId: "checking",
  amountCents: 150000,
  categoryPath: null,
};

const cond = (field: RuleCondition["field"], op: RuleCondition["op"], value: string | number, value2?: number): RuleCondition => ({
  field,
  op,
  value,
  value2,
});

describe("conditionMatches", () => {
  it("compares text case-insensitively for contains, equals and starts_with", () => {
    expect(conditionMatches(cond("description", "contains", "sample cafe"), coffee)).toBe(true);
    expect(conditionMatches(cond("description", "contains", "grocer"), coffee)).toBe(false);
    expect(conditionMatches(cond("vendor", "equals", "SAMPLE CAFE"), coffee)).toBe(true);
    expect(conditionMatches(cond("vendor", "equals", "sample"), coffee)).toBe(false);
    expect(conditionMatches(cond("counterparty", "starts_with", "sample"), coffee)).toBe(true);
    expect(conditionMatches(cond("counterparty", "starts_with", "cafe"), coffee)).toBe(false);
    expect(conditionMatches(cond("account", "equals", "checking"), coffee)).toBe(true);
  });

  it("treats missing counterparty and vendor as empty text", () => {
    expect(conditionMatches(cond("counterparty", "contains", "acme"), salary)).toBe(false);
    expect(conditionMatches(cond("vendor", "equals", ""), salary)).toBe(true);
  });

  it("runs regexes through the guard, case-insensitively", () => {
    expect(conditionMatches(cond("description", "regex", "cafe \\d{4}$"), coffee)).toBe(true);
    expect(conditionMatches(cond("description", "regex", "^payroll"), salary)).toBe(false);
    // An unsafe stored pattern stops matching instead of hanging the process.
    const nested = ["(", "a+", ")+", "$"].join("");
    expect(conditionMatches(cond("description", "regex", nested), { ...coffee, description: "a".repeat(40) })).toBe(false);
  });

  it("compares absolute amounts in currency units", () => {
    expect(conditionMatches(cond("amount", "gt", 4), coffee)).toBe(true);
    expect(conditionMatches(cond("amount", "gt", 4.5), coffee)).toBe(false);
    expect(conditionMatches(cond("amount", "gte", 4.5), coffee)).toBe(true);
    expect(conditionMatches(cond("amount", "lt", 5), coffee)).toBe(true);
    expect(conditionMatches(cond("amount", "lte", 4.49), coffee)).toBe(false);
    expect(conditionMatches(cond("amount", "equals", 4.5), coffee)).toBe(true);
    expect(conditionMatches(cond("amount", "between", 4, 5), coffee)).toBe(true);
    expect(conditionMatches(cond("amount", "between", 5, 10), coffee)).toBe(false);
    // between without an upper bound means exactly the lower bound
    expect(conditionMatches(cond("amount", "between", 4.5), coffee)).toBe(true);
    expect(conditionMatches(cond("amount", "contains", 4), coffee)).toBe(false);
  });

  it("matches direction from the sign", () => {
    expect(conditionMatches(cond("direction", "equals", "expense"), coffee)).toBe(true);
    expect(conditionMatches(cond("direction", "equals", "INCOME"), salary)).toBe(true);
    expect(conditionMatches(cond("direction", "equals", "income"), coffee)).toBe(false);
  });

  it("rejects numeric operators on text fields", () => {
    expect(conditionMatches(cond("description", "gt", 1), coffee)).toBe(false);
  });
});

describe("matcherMatches", () => {
  it("needs every all-condition and at least one any-condition", () => {
    const matcher: RuleMatcher = {
      all: [cond("direction", "equals", "expense")],
      any: [cond("vendor", "contains", "grocer"), cond("vendor", "contains", "cafe")],
    };
    expect(matcherMatches(matcher, coffee)).toBe(true);
    expect(matcherMatches({ ...matcher, any: [cond("vendor", "contains", "grocer")] }, coffee)).toBe(false);
    expect(matcherMatches(matcher, salary)).toBe(false);
    expect(matcherMatches({ all: [], any: [cond("description", "contains", "payroll")] }, salary)).toBe(true);
  });

  it("never matches an empty matcher", () => {
    expect(matcherMatches({ all: [], any: [] }, coffee)).toBe(false);
  });
});

describe("ruleMatcherSchema", () => {
  it("defaults missing lists and requires a condition", () => {
    expect(ruleMatcherSchema.parse({ all: [cond("vendor", "contains", "x")] })).toEqual({
      all: [{ field: "vendor", op: "contains", value: "x" }],
      any: [],
    });
    expect(ruleMatcherSchema.safeParse({}).success).toBe(false);
    expect(ruleMatcherSchema.safeParse({ all: [{ field: "colour", op: "contains", value: "x" }] }).success).toBe(false);
  });

  it("rejects unsafe or invalid regexes", () => {
    const nested = ["(", "x+", ")+"].join("");
    const result = ruleMatcherSchema.safeParse({ all: [cond("description", "regex", nested)] });
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain("Rejected regex");
    expect(ruleMatcherSchema.safeParse({ all: [cond("description", "regex", "(")] }).success).toBe(false);
    expect(ruleMatcherSchema.safeParse({ all: [cond("description", "regex", "cafe|bar")] }).success).toBe(true);
  });
});

describe("ordering", () => {
  const broad = { id: "broad", matcher: { all: [cond("description", "contains", "card")], any: [] }, categoryPath: "A", priority: 100, status: "approved" };
  const exact = { id: "exact", matcher: { all: [cond("vendor", "equals", "sample cafe")], any: [] }, categoryPath: "B", priority: 100, status: "approved" };
  const urgent = { id: "urgent", matcher: { all: [cond("amount", "lt", 10)], any: [] }, categoryPath: "C", priority: 1, status: "approved" };

  it("scores equals over regex over starts_with over contains, and longer values higher", () => {
    expect(specificity(exact.matcher)).toBeGreaterThan(specificity(broad.matcher));
    expect(specificity({ all: [cond("description", "regex", "abc")], any: [] })).toBeGreaterThan(
      specificity({ all: [cond("description", "starts_with", "abc")], any: [] }),
    );
    expect(specificity({ all: [cond("description", "contains", "a".repeat(80))], any: [] })).toBe(2 + 40);
  });

  it("orders by priority first, then specificity, without mutating the input", () => {
    const input = [broad, exact, urgent];
    expect(orderRules(input).map((rule) => rule.id)).toEqual(["urgent", "exact", "broad"]);
    expect(input.map((rule) => rule.id)).toEqual(["broad", "exact", "urgent"]);
  });

  it("returns the first matching rule or null", () => {
    expect(firstMatchingRule([broad, exact, urgent], coffee)?.id).toBe("urgent");
    expect(firstMatchingRule([broad, exact], coffee)?.id).toBe("exact");
    expect(firstMatchingRule([broad, exact], salary)).toBeNull();
  });
});

describe("descriptions", () => {
  it("describes every operator in words", () => {
    expect(describeCondition(cond("vendor", "contains", "cafe"))).toBe('vendor contains "cafe"');
    expect(describeCondition(cond("vendor", "equals", "cafe"))).toBe('vendor is "cafe"');
    expect(describeCondition(cond("description", "starts_with", "CARD"))).toBe('description starts with "CARD"');
    expect(describeCondition(cond("description", "regex", "x"))).toBe("description matches /x/i");
    expect(describeCondition(cond("amount", "gt", 1))).toBe("amount > 1");
    expect(describeCondition(cond("amount", "gte", 1))).toBe("amount ≥ 1");
    expect(describeCondition(cond("amount", "lt", 1))).toBe("amount < 1");
    expect(describeCondition(cond("amount", "lte", 1))).toBe("amount ≤ 1");
    expect(describeCondition(cond("amount", "between", 1, 2))).toBe("amount between 1 and 2");
  });

  it("joins all with and, any with or", () => {
    expect(describeMatcher({ all: [cond("vendor", "contains", "a")], any: [] })).toBe('vendor contains "a"');
    expect(
      describeMatcher({
        all: [cond("direction", "equals", "expense"), cond("amount", "lt", 5)],
        any: [cond("vendor", "contains", "a"), cond("vendor", "contains", "b")],
      }),
    ).toBe('direction is "expense" and amount < 5 and (vendor contains "a" or vendor contains "b")');
  });
});

describe("testMatcher", () => {
  it("counts matches and conflicts, and caps samples at twelve", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      ...coffee,
      id: `c${i}`,
      date: "2026-01-02",
      categoryPath: i % 2 === 0 ? "Expenses:Restaurants" : "Expenses:Food",
    }));
    const report = testMatcher({ all: [cond("vendor", "contains", "cafe")], any: [] }, [...many, { ...salary, date: "2026-01-05" }], "Expenses:Restaurants");
    expect(report).toMatchObject({ total: 21, matched: 20, conflicts: 10 });
    expect(report.samples).toHaveLength(12);
    expect(report.samples[0]).toMatchObject({ id: "c0", date: "2026-01-02", amountCents: -450 });
  });

  it("does not report conflicts without a target category or for uncategorised rows", () => {
    expect(testMatcher({ all: [cond("direction", "equals", "income")], any: [] }, [salary]).conflicts).toBe(0);
    expect(testMatcher({ all: [cond("direction", "equals", "income")], any: [] }, [salary], "Income").conflicts).toBe(0);
  });
});

describe("local rule proposals", () => {
  it("proposes a vendor rule when a vendor is known", () => {
    const proposal = localRuleProposal({
      description: coffee.description,
      counterparty: coffee.counterparty,
      vendor: "sample cafe",
      categoryPath: "Expenses:Restaurants",
      categoryLabel: "Restaurants",
    });
    expect(proposal).toMatchObject({
      source: "local",
      matcher: { all: [{ field: "vendor", op: "contains", value: "sample cafe" }], any: [] },
    });
    expect(proposal.promptText).toBe("Anything from sample cafe goes to Restaurants.");
    expect(ruleMatcherSchema.safeParse(proposal.matcher).success).toBe(true);
  });

  it("derives a vendor token from the description, or falls back to a description match", () => {
    const derived = localRuleProposal({ description: "CARD PAYMENT CORNER GROCER", counterparty: null, vendor: null, categoryPath: "X", categoryLabel: "X" });
    expect(derived.matcher.all[0].field).toBe("vendor");
    const fallback = localRuleProposal({ description: "#1 / 2", counterparty: null, vendor: "  ", categoryPath: "X", categoryLabel: "X" });
    expect(fallback.matcher.all[0].field).toBe("description");
  });

  it("picks the most common vendor token of a cluster", () => {
    const matcher = clusterProposal({
      descriptions: ["CARD PAYMENT TRAM PASS", "CARD PAYMENT TRAM PASS", "CARD PAYMENT BOOK NOOK"],
      categoryPath: "X",
      categoryLabel: "X",
    });
    expect(matcher.all[0].field).toBe("vendor");
    expect(String(matcher.all[0].value)).toMatch(/tram/i);
    expect(clusterProposal({ descriptions: ["#1 / 2"], categoryPath: "X", categoryLabel: "X" }).all[0]).toMatchObject({
      field: "description",
      value: "#1 / 2",
    });
  });
});
