import { deleteStatement } from "@/lib/server/statements";
import { fail, json } from "@/lib/server/http";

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
