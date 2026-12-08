import { RulesManager } from "./manager";
import { PageHeader } from "@/components/ui/primitives";
import { describeMatcher } from "@/lib/rules/engine";
import { loadRules } from "@/lib/server/rules";
import { terminalCategories } from "@/lib/server/categories";
import { aiReady } from "@/lib/settings";
import { getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export default async function RulesPage() {
  const t = await getT("rules");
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
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
      />
      <RulesManager rules={rules} categories={terminalCategories()} hasKey={aiReady()} />
    </>
  );
}
