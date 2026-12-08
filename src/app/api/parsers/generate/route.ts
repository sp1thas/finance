import { eq, max } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { accounts, parsers, statements } from "@/db/schema";
import { generateParserDraft, parserDraftRequest, type ParserDraftInput } from "@/lib/ai/tasks";
import { preflight } from "@/lib/ai/preflight";
import { ulid } from "@/lib/ids";
import { applyParserSpec } from "@/lib/parser/apply";
import { guessSpec, sampleForPrompt } from "@/lib/parser/guess";
import { headerSignature, parserSpecSchema } from "@/lib/parser/spec";
import { bad, fail, json, readJson } from "@/lib/server/http";

const bodySchema = z.object({
  statementId: z.string().min(1),
  notes: z.string().max(2000).default(""),
  model: z.string().optional(),
  dryRun: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const body = bodySchema.parse(await readJson(request));
    const db = getDb();

    const statement = db.select().from(statements).where(eq(statements.id, body.statementId)).get();
    if (!statement) return bad("Statement not found", 404);

    const account = db.select().from(accounts).where(eq(accounts.id, statement.accountId)).get();
    if (!account) return bad("Account not found", 404);

    const guess = guessSpec(statement.raw);
    const sample = sampleForPrompt(statement.raw, 25);

    const input: ParserDraftInput = {
      account: {
        org: account.org,
        person: account.person,
        type: account.type,
        currency: account.currency,
      },
      header: sample.header,
      rows: sample.rows,
      delimiter: sample.delimiter,
      userNotes: body.notes,
      heuristic: guess.spec,
      model: body.model,
    };
    if (body.dryRun) return json({ dryRun: true, preflight: await preflight([parserDraftRequest(input)]) });

    const { draft, model } = await generateParserDraft(input);

    const spec = parserSpecSchema.parse(draft.spec);
    const signature = headerSignature(sample.header);

    const highest = db
      .select({ version: max(parsers.version) })
      .from(parsers)
      .where(eq(parsers.accountId, account.id))
      .get();
    const version = (highest?.version ?? 0) + 1;

    const parserId = ulid();
    db.insert(parsers)
      .values({
        id: parserId,
        accountId: account.id,
        version,
        prompt: draft.prompt,
        spec: JSON.stringify(spec),
        headerSignature: signature,
        sampleHeader: JSON.stringify(sample.header),
        status: "draft",
        model,
        notes: body.notes || null,
        createdAt: new Date().toISOString(),
      })
      .run();

    const preview = applyParserSpec(statement.raw, spec);

    return json({
      parserId,
      version,
      model,
      prompt: draft.prompt,
      spec,
      warnings: draft.warnings,
      preview: {
        header: preview.header,
        transactions: preview.transactions.slice(0, 100),
        anomalies: preview.anomalies,
        stats: preview.stats,
      },
    });
  } catch (error) {
    return fail(error);
  }
}
