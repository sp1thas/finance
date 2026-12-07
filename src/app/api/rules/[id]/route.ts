import { z } from "zod";
import { ruleMatcherSchema } from "@/lib/rules/engine";
import { deleteRule, updateRule } from "@/lib/server/rules";
import { bad, fail, json, readJson } from "@/lib/server/http";

const patchSchema = z.object({
  status: z.enum(["proposed", "approved", "disabled"]).optional(),
  promptText: z.string().min(3).max(2000).optional(),
  matcher: ruleMatcherSchema.optional(),
  categoryPath: z.string().min(3).optional(),
  priority: z.number().int().min(0).max(1000).optional(),
});

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const body = patchSchema.parse(await readJson(request));
    const rule = updateRule(id, body);
    if (!rule) return bad("Rule not found or invalid", 404);
    return json({ rule });
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    if (!deleteRule(id)) return bad("Rule not found", 404);
    return json({ deleted: true });
  } catch (error) {
    return fail(error);
  }
}
