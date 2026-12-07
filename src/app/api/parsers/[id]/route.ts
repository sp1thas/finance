import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { parsers } from "@/db/schema";
import { parserSpecSchema } from "@/lib/parser/spec";
import { bad, fail, json, readJson } from "@/lib/server/http";

const patchSchema = z.object({
  prompt: z.string().min(1).optional(),
  spec: parserSpecSchema.optional(),
  status: z.enum(["draft", "approved", "archived"]).optional(),
});

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const body = patchSchema.parse(await readJson(request));
    const db = getDb();
    const parser = db.select().from(parsers).where(eq(parsers.id, id)).get();
    if (!parser) return bad("Parser not found", 404);

    const values: Record<string, unknown> = {};
    if (body.prompt) values.prompt = body.prompt;
    if (body.spec) values.spec = JSON.stringify(body.spec);
    if (body.status) values.status = body.status;

    db.update(parsers).set(values).where(eq(parsers.id, id)).run();
    const updated = db.select().from(parsers).where(eq(parsers.id, id)).get()!;
    return json({ parser: { ...updated, spec: JSON.parse(updated.spec) } });
  } catch (error) {
    return fail(error);
  }
}
