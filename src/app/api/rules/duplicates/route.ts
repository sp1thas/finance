import { findRuleIssues } from "@/lib/rules/duplicates";
import { loadRules } from "@/lib/server/rules";
import { fail, json } from "@/lib/server/http";

export async function GET() {
  try {
    const rules = loadRules().map((rule) => ({
      id: rule.id,
      promptText: rule.promptText,
      matcher: rule.matcher,
      categoryPath: rule.categoryPath,
      priority: rule.priority,
      status: rule.status,
      hitCount: rule.hitCount,
      createdAt: rule.createdAt,
    }));
    return json({ findings: findRuleIssues(rules), scanned: rules.length });
  } catch (error) {
    return fail(error);
  }
}
