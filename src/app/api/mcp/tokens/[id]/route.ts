import { revokeToken } from "@/lib/mcp/tokens";
import { bad, fail, json } from "@/lib/server/http";

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    return revokeToken(id) ? json({ ok: true }) : bad("No active token with that id", 404);
  } catch (error) {
    return fail(error);
  }
}
