import { PageHeader } from "@/components/ui/primitives";
import { TransfersList } from "./list";
import { loadConfirmedTransfers, loadTransferSuggestions } from "@/lib/server/transfers";

export const dynamic = "force-dynamic";

export default function TransfersPage() {
  const suggestions = loadTransferSuggestions();
  const confirmed = loadConfirmedTransfers();

  return (
    <>
      <PageHeader
        eyebrow="Transfers"
        title="Money moving between your own accounts"
        description="An outflow from one account and an inflow to another are the same euro twice. Match the legs here and both stop counting as spend or income."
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
