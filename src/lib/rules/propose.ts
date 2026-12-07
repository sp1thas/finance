import { vendorToken } from "@/lib/parser/normalize";
import type { RuleMatcher } from "./engine";

export type RuleProposal = {
  promptText: string;
  matcher: RuleMatcher;
  rationale: string;
  source: "local" | "ai";
};

/**
 * Deterministic widening proposal, used when no API key is configured or when
 * the AI call fails. It matches on the vendor token, which is the safest
 * generalisation of a single categorisation.
 */
export function localRuleProposal(input: {
  description: string;
  counterparty: string | null;
  vendor: string | null;
  categoryPath: string;
  categoryLabel: string;
}): RuleProposal {
  const token = (input.vendor && input.vendor.trim()) || vendorToken(input.description);
  const safeToken = token.trim();
  const condition = safeToken
    ? { field: "vendor" as const, op: "contains" as const, value: safeToken }
    : { field: "description" as const, op: "contains" as const, value: input.counterparty ?? input.description.slice(0, 24) };

  return {
    promptText: `Anything from ${safeToken || "this merchant"} goes to ${input.categoryLabel}.`,
    matcher: { all: [condition], any: [] },
    rationale: `Matches the merchant token "${safeToken}" across accounts.`,
    source: "local",
  };
}

/** A merchant-level proposal for a whole cluster of transactions. */
export function clusterProposal(input: {
  descriptions: string[];
  categoryPath: string;
  categoryLabel: string;
}): RuleMatcher {
  const tokens = input.descriptions.map((description) => vendorToken(description)).filter(Boolean);
  const counts = new Map<string, number>();
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return {
    all: [{ field: best ? "vendor" : "description", op: "contains", value: best ?? input.descriptions[0].slice(0, 24) }],
    any: [],
  };
}
