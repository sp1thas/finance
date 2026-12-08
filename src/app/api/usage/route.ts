import { usageSummary } from "@/lib/server/usage";
import { fail, json } from "@/lib/server/http";

/** Per-task model usage and cost totals from llm_calls, plus the monthly cap. */
export async function GET() {
  try {
    return json(usageSummary());
  } catch (error) {
    return fail(error);
  }
}
