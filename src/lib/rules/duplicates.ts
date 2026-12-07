import type { RuleCondition, RuleMatcher } from "./engine";

/**
 * Duplicate and redundancy detection for rules.
 *
 * Two rules that match the same transactions are not free: they shadow each
 * other by priority, the hit counts split, and the ledger becomes hard to
 * audit. This module only claims what it can prove from the matchers, and
 * deliberately leaves overrides alone.
 */

export type RuleForDuplicates = {
  id: string;
  promptText: string;
  matcher: RuleMatcher;
  categoryPath: string;
  priority: number;
  status: string;
  hitCount: number;
  createdAt?: string;
};

export type RuleRef = {
  id: string;
  promptText: string;
  categoryPath: string;
};

export type RuleFinding = {
  kind: "duplicate" | "subsumed" | "conflict";
  severity: "high" | "medium";
  keep: RuleRef;
  remove: RuleRef;
  reason: string;
};

function canonical(matcher: RuleMatcher): string {
  const normalise = (conditions: RuleCondition[] | undefined) =>
    (conditions ?? [])
      .map(
        (condition) =>
          `${condition.field}:${condition.op}:${String(condition.value).toLowerCase()}:${condition.value2 ?? ""}`,
      )
      .sort();
  return JSON.stringify({ all: normalise(matcher.all), any: normalise(matcher.any) });
}

function normalisePrompt(prompt: string): string {
  return prompt
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N} ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Does condition `a` accept everything condition `b` accepts? */
function conditionCovers(a: RuleCondition, b: RuleCondition): boolean {
  if (a.field !== b.field || a.op !== b.op) return false;
  if (typeof a.value === "number" || typeof b.value === "number") {
    return a.value === b.value && a.value2 === b.value2;
  }
  const left = String(a.value).toLowerCase().trim();
  const right = String(b.value).toLowerCase().trim();
  if (!left || !right) return false;
  if (a.op === "contains" || a.op === "starts_with") return right.includes(left);
  return left === right;
}

/**
 * Does `broad` subsume `narrow`? Only the common single-clause shape is
 * analysed; matchers with `any` clauses are compared for equality only.
 */
function subsumes(broad: RuleMatcher, narrow: RuleMatcher): boolean {
  const broadAny = broad.any ?? [];
  const narrowAny = narrow.any ?? [];
  if (broadAny.length > 0 || narrowAny.length > 0) return false;
  const a = broad.all ?? [];
  const b = narrow.all ?? [];
  if (a.length === 0 || a.length > b.length) return false;
  return a.every((condition) => b.some((other) => conditionCovers(condition, other)));
}

function ref(rule: RuleForDuplicates): RuleRef {
  return { id: rule.id, promptText: rule.promptText, categoryPath: rule.categoryPath };
}

/** Prefer keeping the rule with more history, then the older one. */
function preferRemoval(a: RuleForDuplicates, b: RuleForDuplicates): [RuleForDuplicates, RuleForDuplicates] {
  if (a.hitCount !== b.hitCount) return a.hitCount > b.hitCount ? [a, b] : [b, a];
  if (a.createdAt && b.createdAt && a.createdAt !== b.createdAt) {
    return a.createdAt < b.createdAt ? [a, b] : [b, a];
  }
  return [a, b];
}

export function findRuleIssues(rules: RuleForDuplicates[]): RuleFinding[] {
  const active = rules.filter((rule) => rule.status !== "disabled");
  const findings: RuleFinding[] = [];
  const suggestedRemoval = new Set<string>();

  // One matcher, several rules: keep the one with the most history and drop
  // the rest. Same category means a duplicate, different means a conflict.
  const byMatcher = new Map<string, RuleForDuplicates[]>();
  for (const rule of active) {
    const key = canonical(rule.matcher);
    const group = byMatcher.get(key) ?? [];
    group.push(rule);
    byMatcher.set(key, group);
  }

  for (const group of byMatcher.values()) {
    if (group.length < 2) continue;
    let keep = group[0];
    for (const candidate of group.slice(1)) {
      [keep] = preferRemoval(keep, candidate);
    }
    for (const other of group) {
      if (other.id === keep.id) continue;
      const sameCategory = other.categoryPath === keep.categoryPath;
      findings.push({
        kind: sameCategory ? "duplicate" : "conflict",
        severity: "high",
        keep: ref(keep),
        remove: ref(other),
        reason: sameCategory
          ? "Identical matcher and category, so one of them never fires."
          : "Same matcher but different categories; priority decides which wins.",
      });
      suggestedRemoval.add(other.id);
    }
  }

  // Identical wording with a different matcher, same category.
  const byPrompt = new Map<string, RuleForDuplicates[]>();
  for (const rule of active) {
    if (suggestedRemoval.has(rule.id)) continue;
    const key = `${normalisePrompt(rule.promptText)}|${rule.categoryPath}`;
    const group = byPrompt.get(key) ?? [];
    group.push(rule);
    byPrompt.set(key, group);
  }
  for (const group of byPrompt.values()) {
    if (group.length < 2) continue;
    let keep = group[0];
    for (const candidate of group.slice(1)) {
      [keep] = preferRemoval(keep, candidate);
    }
    for (const other of group) {
      if (other.id === keep.id) continue;
      findings.push({
        kind: "duplicate",
        severity: "medium",
        keep: ref(keep),
        remove: ref(other),
        reason: "Same wording and category with different matchers.",
      });
      suggestedRemoval.add(other.id);
    }
  }

  // A narrow rule already covered by a broader one with the same category.
  // Same-category-only on purpose: a narrower rule with another category is an
  // intentional override, not a mistake.
  const candidates = active.filter((rule) => !suggestedRemoval.has(rule.id));
  for (let i = 0; i < candidates.length; i += 1) {
    for (let j = i + 1; j < candidates.length; j += 1) {
      const left = candidates[i];
      const right = candidates[j];
      if (left.categoryPath !== right.categoryPath) continue;
      if (suggestedRemoval.has(left.id) || suggestedRemoval.has(right.id)) continue;

      const leftCoversRight = subsumes(left.matcher, right.matcher);
      const rightCoversLeft = subsumes(right.matcher, left.matcher);
      if (leftCoversRight && !rightCoversLeft) {
        findings.push({
          kind: "subsumed",
          severity: "medium",
          keep: ref(left),
          remove: ref(right),
          reason: `“${left.promptText}” already covers “${right.promptText}”.`,
        });
        suggestedRemoval.add(right.id);
      } else if (rightCoversLeft && !leftCoversRight) {
        findings.push({
          kind: "subsumed",
          severity: "medium",
          keep: ref(right),
          remove: ref(left),
          reason: `“${right.promptText}” already covers “${left.promptText}”.`,
        });
        suggestedRemoval.add(left.id);
      }
    }
  }

  const order = { high: 0, medium: 1 } as const;
  return findings.sort((a, b) => order[a.severity] - order[b.severity]).slice(0, 40);
}
