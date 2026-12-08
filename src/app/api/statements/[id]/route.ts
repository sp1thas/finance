import { z } from "zod";
import { MAX_BALANCE_CENTS, setStatementBalances } from "@/lib/server/balances";
import { deleteStatement } from "@/lib/server/statements";
import { fail, json, readJson } from "@/lib/server/http";

const balance = z.number().int().min(-MAX_BALANCE_CENTS).max(MAX_BALANCE_CENTS).nullable();
const balancesSchema = z.object({ openingCents: balance, closingCents: balance });

/** Sets or clears the statement's opening and closing balances (integer cents, null to clear). */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const body = balancesSchema.parse(await readJson(request));
    return json(setStatementBalances(id, body));
  } catch (error) {
    return fail(error);
  }
}

/**
 * Import undo: deletes the statement, its transactions and what derives from
 * them, then re-evaluates dedup for the rest of the account. Behind the
 * sign-in and the same-origin check like every route; the UI asks first.
 */
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    return json(deleteStatement(id));
  } catch (error) {
    return fail(error);
  }
}
