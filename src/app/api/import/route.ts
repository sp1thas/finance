import { and, eq, max } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { accounts, parsers, statements } from "@/db/schema";
import { ulid } from "@/lib/ids";
import { applyParserSpec, hasBlockingAnomalies } from "@/lib/parser/apply";
import { headerSignature, parserSpecSchema } from "@/lib/parser/spec";
import { importParsedRows } from "@/lib/import";
import { bad, fail, json, readJson } from "@/lib/server/http";

const bodySchema = z.object({
  statementId: z.string().min(1),
  prompt: z.string().min(1),
  spec: parserSpecSchema,
});

export async function POST(request: Request) {
  try {
    const body = bodySchema.parse(await readJson(request));
    const db = getDb();

    const statement = db.select().from(statements).where(eq(statements.id, body.statementId)).get();
    if (!statement) return bad("Statement not found", 404);
    if (statement.status === "imported") return bad("This file has already been imported", 409);

    const account = db.select().from(accounts).where(eq(accounts.id, statement.accountId)).get();
    if (!account) return bad("Account not found", 404);

    const parsed = applyParserSpec(statement.raw, body.spec);
    if (hasBlockingAnomalies(parsed)) {
      return json(
        {
          error: "The parser cannot be trusted on this file yet",
          anomalies: parsed.anomalies,
          stats: parsed.stats,
        },
        422,
      );
    }

    const signature = headerSignature(parsed.header);
    const serialized = JSON.stringify(body.spec);

    const identical = db
      .select()
      .from(parsers)
      .where(
        and(
          eq(parsers.accountId, account.id),
          eq(parsers.headerSignature, signature),
          eq(parsers.status, "approved"),
        ),
      )
      .all()
      .find((parser) => parser.prompt === body.prompt && parser.spec === serialized);

    let parserId: string;
    let version: number;

    if (identical) {
      parserId = identical.id;
      version = identical.version;
    } else {
      // One approved parser per account and header shape; keep the rest as history.
      db.update(parsers)
        .set({ status: "archived" })
        .where(
          and(
            eq(parsers.accountId, account.id),
            eq(parsers.headerSignature, signature),
            eq(parsers.status, "approved"),
          ),
        )
        .run();

      const highest = db
        .select({ version: max(parsers.version) })
        .from(parsers)
        .where(eq(parsers.accountId, account.id))
        .get();
      version = (highest?.version ?? 0) + 1;

      parserId = ulid();
      db.insert(parsers)
        .values({
          id: parserId,
          accountId: account.id,
          version,
          prompt: body.prompt,
          spec: serialized,
          headerSignature: signature,
          sampleHeader: JSON.stringify(parsed.header),
          status: "approved",
          model: null,
          createdAt: new Date().toISOString(),
        })
        .run();
    }

    const report = importParsedRows({
      statementId: statement.id,
      accountId: account.id,
      currency: account.currency,
      rows: parsed.transactions,
      anomalies: parsed.anomalies,
    });

    db.update(statements)
      .set({
        status: "imported",
        parserId,
        rowCount: parsed.stats.dataRows,
        report: JSON.stringify(report),
        importedAt: new Date().toISOString(),
      })
      .where(eq(statements.id, statement.id))
      .run();

    return json({ report, parserId, version, stats: parsed.stats });
  } catch (error) {
    return fail(error);
  }
}
