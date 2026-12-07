import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { statements } from "@/db/schema";
import { applyParserSpec } from "@/lib/parser/apply";
import { parserSpecSchema } from "@/lib/parser/spec";
import { bad, fail, json, readJson } from "@/lib/server/http";

const bodySchema = z.object({
  statementId: z.string().min(1),
  spec: parserSpecSchema,
});

export async function POST(request: Request) {
  try {
    const body = bodySchema.parse(await readJson(request));
    const statement = getDb().select().from(statements).where(eq(statements.id, body.statementId)).get();
    if (!statement) return bad("Statement not found", 404);

    const result = applyParserSpec(statement.raw, body.spec);
    return json({
      header: result.header,
      transactions: result.transactions.slice(0, 200),
      anomalies: result.anomalies,
      stats: result.stats,
    });
  } catch (error) {
    return fail(error);
  }
}
