import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { transactions } from "@/db/schema";
import { categorizeTransaction, deleteTransaction, updateTransaction } from "@/lib/server/transactions";
import { bad, fail, json, readJson } from "@/lib/server/http";

const patchSchema = z.object({
  categoryPath: z.string().nullable().optional(),
  status: z.enum(["uncategorized", "suggested", "approved", "excluded"]).optional(),
  notes: z.string().max(2000).nullable().optional(),
});

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const body = patchSchema.parse(await readJson(request));
    const db = getDb();
    const existing = db.select({ id: transactions.id }).from(transactions).where(eq(transactions.id, id)).get();
    if (!existing) return bad("Transaction not found", 404);

    if (typeof body.categoryPath === "string") {
      const result = categorizeTransaction({
        transactionId: id,
        categoryPath: body.categoryPath,
        status: body.status === "suggested" ? "suggested" : "approved",
        source: "manual",
      });
      if (!result.ok) return bad(result.error, 422);
      return json({ transaction: result.transaction, proposal: result.proposal });
    }

    const transaction = updateTransaction({
      id,
      categoryPath: body.categoryPath === null ? null : undefined,
      status: body.status,
      notes: body.notes,
    });
    if (!transaction) return bad("Transaction not found", 404);
    return json({ transaction, proposal: null });
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    if (!deleteTransaction(id)) return bad("Transaction not found", 404);
    return json({ deleted: true });
  } catch (error) {
    return fail(error);
  }
}
