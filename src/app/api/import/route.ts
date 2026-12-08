import { z } from "zod";
import { parserSpecSchema } from "@/lib/parser/spec";
import { ImportBlockedError, importStatement } from "@/lib/server/imports";
import { fail, json, readJson } from "@/lib/server/http";

const bodySchema = z.object({
  statementId: z.string().min(1),
  prompt: z.string().min(1),
  spec: parserSpecSchema,
});

export async function POST(request: Request) {
  try {
    const body = bodySchema.parse(await readJson(request));
    return json(importStatement(body));
  } catch (error) {
    if (error instanceof ImportBlockedError) {
      return json({ error: error.message, anomalies: error.anomalies, stats: error.stats }, error.status);
    }
    return fail(error);
  }
}
