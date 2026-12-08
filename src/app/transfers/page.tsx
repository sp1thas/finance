import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { TransfersList } from "./list";
import { loadConfirmedTransfers, loadTransferSuggestions } from "@/lib/server/transfers";
import { getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("transfers");
  return { title: t("metaTitle") };
}

export default async function TransfersPage() {
  const t = await getT("transfers");
  const suggestions = loadTransferSuggestions();
  const confirmed = loadConfirmedTransfers();

  return (
    <>
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
      />
      <TransfersList
        suggestions={suggestions.map((suggestion) => ({
          score: suggestion.score,
          reasons: suggestion.reasons,
          debit: suggestion.debit,
          credit: suggestion.credit,
        }))}
        confirmed={confirmed}
      />
    </>
  );
}
