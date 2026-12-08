import { z } from "zod";
import { checkRegex, safeRegexTest } from "./regex-guard";

export const ruleConditionSchema = z.object({
  field: z.enum(["description", "counterparty", "vendor", "account", "amount", "direction"]),
  op: z.enum(["contains", "equals", "starts_with", "regex", "gt", "gte", "lt", "lte", "between"]),
  value: z.union([z.string(), z.number()]),
  value2: z.number().nullish(),
});

export const ruleMatcherSchema = z
  .object({
    all: z.array(ruleConditionSchema).default([]),
    any: z.array(ruleConditionSchema).default([]),
  })
  .refine((matcher) => matcher.all.length + matcher.any.length > 0, {
    message: "A matcher needs at least one condition",
  })
  .superRefine((matcher, ctx) => {
    for (const condition of [...matcher.all, ...matcher.any]) {
      if (condition.op !== "regex") continue;
      const check = checkRegex(String(condition.value));
      if (!check.ok) ctx.addIssue({ code: "custom", message: `Rejected regex: ${check.reason}` });
    }
  });

export type RuleCondition = z.infer<typeof ruleConditionSchema>;
export type RuleMatcher = z.infer<typeof ruleMatcherSchema>;

export type RuleTarget = {
  id?: string;
  description: string;
  counterparty: string | null;
  vendor: string | null;
  accountId: string;
  amountCents: number;
  categoryPath?: string | null;
};

function textOf(target: RuleTarget, field: RuleCondition["field"]): string {
  switch (field) {
    case "description":
      return target.description ?? "";
    case "counterparty":
      return target.counterparty ?? "";
    case "vendor":
      return target.vendor ?? "";
    case "account":
      return target.accountId;
    default:
      return "";
  }
}

export function conditionMatches(condition: RuleCondition, target: RuleTarget): boolean {
  const { field, op } = condition;

  if (field === "amount") {
    const amount = Math.abs(target.amountCents) / 100;
    const value = Number(condition.value);
    switch (op) {
      case "gt":
        return amount > value;
      case "gte":
        return amount >= value;
      case "lt":
        return amount < value;
      case "lte":
        return amount <= value;
      case "between":
        return amount >= value && amount <= Number(condition.value2 ?? value);
      case "equals":
        return Math.abs(amount - value) < 0.005;
      default:
        return false;
    }
  }

  if (field === "direction") {
    const direction = target.amountCents >= 0 ? "income" : "expense";
    return String(condition.value).toLowerCase() === direction;
  }

  const text = textOf(target, field).toLowerCase();
  const raw = String(condition.value);
  const value = raw.toLowerCase();

  switch (op) {
    case "contains":
      return text.includes(value);
    case "equals":
      return text === value;
    case "starts_with":
      return text.startsWith(value);
    case "regex":
      return safeRegexTest(raw, textOf(target, field));
    default:
      return false;
  }
}

export function matcherMatches(matcher: RuleMatcher, target: RuleTarget): boolean {
  const all = matcher.all ?? [];
  const any = matcher.any ?? [];
  if (all.length === 0 && any.length === 0) return false;
  const allPass = all.every((condition) => conditionMatches(condition, target));
  const anyPass = any.length === 0 || any.some((condition) => conditionMatches(condition, target));
  return allPass && anyPass;
}

/** Lower priority number wins; longer, more literal conditions beat broad ones. */
export function specificity(matcher: RuleMatcher): number {
  const conditions = [...(matcher.all ?? []), ...(matcher.any ?? [])];
  return conditions.reduce((total, condition) => {
    const length = String(condition.value).length;
    const weight = condition.op === "equals" ? 20 : condition.op === "regex" ? 12 : condition.op === "starts_with" ? 6 : 2;
    return total + weight + Math.min(length, 40);
  }, 0);
}

export type RuleLike = {
  id: string;
  matcher: RuleMatcher;
  categoryPath: string;
  priority: number;
  status: string;
};

export function orderRules<T extends RuleLike>(rules: T[]): T[] {
  return [...rules].sort(
    (a, b) => a.priority - b.priority || specificity(b.matcher) - specificity(a.matcher),
  );
}

export function firstMatchingRule<T extends RuleLike>(rules: T[], target: RuleTarget): T | null {
  for (const rule of orderRules(rules)) {
    if (matcherMatches(rule.matcher, target)) return rule;
  }
  return null;
}

export function describeCondition(condition: RuleCondition): string {
  const field = condition.field === "description" ? "description" : condition.field;
  switch (condition.op) {
    case "contains":
      return `${field} contains "${condition.value}"`;
    case "equals":
      return `${field} is "${condition.value}"`;
    case "starts_with":
      return `${field} starts with "${condition.value}"`;
    case "regex":
      return `${field} matches /${condition.value}/i`;
    case "gt":
      return `${field} > ${condition.value}`;
    case "gte":
      return `${field} ≥ ${condition.value}`;
    case "lt":
      return `${field} < ${condition.value}`;
    case "lte":
      return `${field} ≤ ${condition.value}`;
    case "between":
      return `${field} between ${condition.value} and ${condition.value2}`;
    default:
      return `${field} ${condition.op} ${condition.value}`;
  }
}

export function describeMatcher(matcher: RuleMatcher): string {
  const all = (matcher.all ?? []).map(describeCondition);
  const any = (matcher.any ?? []).map(describeCondition);
  const parts: string[] = [];
  if (all.length === 1 && any.length === 0) return all[0];
  if (all.length > 0) parts.push(all.join(" and "));
  if (any.length > 0) parts.push(`(${any.join(" or ")})`);
  return parts.join(" and ");
}

export type MatcherTest = {
  total: number;
  matched: number;
  conflicts: number;
  samples: { id?: string; description: string; date?: string; amountCents: number; categoryPath?: string | null }[];
};

/** Test a matcher against history before the user approves it. */
export function testMatcher(
  matcher: RuleMatcher,
  targets: (RuleTarget & { date?: string })[],
  categoryPath?: string,
): MatcherTest {
  const matched = targets.filter((target) => matcherMatches(matcher, target));
  const conflicts = categoryPath
    ? matched.filter((target) => target.categoryPath && target.categoryPath !== categoryPath)
    : [];
  return {
    total: targets.length,
    matched: matched.length,
    conflicts: conflicts.length,
    samples: matched.slice(0, 12).map((target) => ({
      id: target.id,
      description: target.description.slice(0, 90),
      date: target.date,
      amountCents: target.amountCents,
      categoryPath: target.categoryPath,
    })),
  };
}
