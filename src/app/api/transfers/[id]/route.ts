import { unlinkTransfer } from "@/lib/server/transfers";
import { bad, fail, json } from "@/lib/server/http";

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    if (!unlinkTransfer(id)) return bad("Transfer not found", 404);
    return json({ deleted: true });
  } catch (error) {
    return fail(error);
  }
}
