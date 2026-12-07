import { RulesManager } from "./manager";
import { PageHeader } from "@/components/ui/primitives";
import { describeMatcher } from "@/lib/rules/engine";
import { loadRules } from "@/lib/server/rules";
import { terminalCategories } from "@/lib/server/categories";
import { resolveApiKey } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default function RulesPage() {
  const rules = loadRules().map((rule) => ({
    id: rule.id,
    promptText: rule.promptText,
    categoryPath: rule.categoryPath,
    status: rule.status,
    hitCount: rule.hitCount,
    provenance: rule.provenance,
    createdAt: rule.createdAt,
    summary: describeMatcher(rule.matcher),
    matcher: rule.matcher,
  }));

  return (
    <>
      <PageHeader
        eyebrow="Rules"
        title="Prose in, matcher out"
        description="A rule is a sentence you can audit and a matcher that runs. Every rule is tested against history before it is approved, so a broad one cannot quietly eat the ledger."
      />
      <RulesManager rules={rules} categories={terminalCategories()} hasKey={Boolean(resolveApiKey())} />
    </>
  );
}
