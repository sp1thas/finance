import { loadDemoData, removeDemoData } from "@/lib/server/demo";
import { fail, json } from "@/lib/server/http";

/** Loads the synthetic demo statements. No API key needed. */
export async function POST() {
  try {
    return json(await loadDemoData(), 201);
  } catch (error) {
    return fail(error);
  }
}

/** Removes the demo accounts, statements and transactions, and nothing else. */
export async function DELETE() {
  try {
    return json(removeDemoData());
  } catch (error) {
    return fail(error);
  }
}
