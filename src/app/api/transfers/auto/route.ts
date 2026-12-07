import { confirmTransfer, loadTransferSuggestions } from "@/lib/server/transfers";
import { fail, json } from "@/lib/server/http";

/** Confirms only the pairs the matcher is confident about. */
export async function POST() {
  try {
    const suggestions = loadTransferSuggestions().filter((suggestion) => suggestion.score >= 80);
    let confirmed = 0;
    const failures: string[] = [];
    for (const suggestion of suggestions) {
      const result = confirmTransfer({
        debitId: suggestion.debit.id,
        creditId: suggestion.credit.id,
        score: suggestion.score,
        method: "suggested",
      });
      if (result.ok) confirmed += 1;
      else failures.push(result.error);
    }
    return json({ confirmed, attempted: suggestions.length, failures });
  } catch (error) {
    return fail(error);
  }
}
