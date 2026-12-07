import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, parsers, statements } from "@/db/schema";
import { fileHash } from "@/lib/dedup";
import { fileToCsv } from "@/lib/ingest/file-to-csv";
import { ulid } from "@/lib/ids";
import { guessSpec } from "@/lib/parser/guess";
import { bad, fail, json } from "@/lib/server/http";

const MAX_BYTES = 6_000_000;

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const file = form.get("file");
    const accountId = String(form.get("accountId") ?? "").trim();

    if (!(file instanceof File)) return bad("Attach a CSV or XLSX file");
    if (!accountId) return bad("Choose an account");
    if (file.size > MAX_BYTES) return bad("That file is larger than 6 MB", 413);

    const db = getDb();
    const account = db.select().from(accounts).where(eq(accounts.id, accountId)).get();
    if (!account) return bad("Unknown account", 404);

    const buffer = Buffer.from(await file.arrayBuffer());
    let converted;
    try {
      converted = await fileToCsv(buffer, file.name || "");
    } catch (error) {
      return bad(error instanceof Error ? error.message : "Could not read that file", 422);
    }
    const raw = converted.csv;
    if (!raw.trim()) return bad("The file is empty");

    const hash = fileHash(raw);
    const existing = db.select().from(statements).where(eq(statements.fileHash, hash)).get();
    if (existing) {
      const guess = guessSpec(existing.raw);
      const approved = findApprovedParser(existing.accountId, guess.signature);
      return json({
        duplicate: true,
        statementId: existing.id,
        alreadyImported: existing.status === "imported",
        accountId: existing.accountId,
        filename: existing.filename,
        header: guess.header,
        signature: guess.signature,
        guess: {
          spec: guess.spec,
          confidence: guess.confidence,
          notes: guess.notes,
          sampleRows: guess.sampleRows.slice(0, 20),
          headerRow: guess.headerRow,
          dataStartRow: guess.dataStartRow,
        },
        approvedParser: approved,
      });
    }

    const guess = guessSpec(raw);
    const statement = {
      id: ulid(),
      accountId,
      filename: file.name || "statement.csv",
      fileHash: hash,
      raw,
      rowCount: 0,
      status: "uploaded",
      createdAt: new Date().toISOString(),
    };
    db.insert(statements).values(statement).run();

    return json({
      duplicate: false,
      alreadyImported: false,
      statementId: statement.id,
      accountId,
      filename: statement.filename,
      source: converted.source,
      sheetName: converted.sheetName ?? null,
      header: guess.header,
      signature: guess.signature,
      guess: {
        spec: guess.spec,
        confidence: guess.confidence,
        notes: guess.notes,
        sampleRows: guess.sampleRows.slice(0, 20),
        headerRow: guess.headerRow,
        dataStartRow: guess.dataStartRow,
      },
      approvedParser: findApprovedParser(accountId, guess.signature),
    });
  } catch (error) {
    return fail(error);
  }
}

function findApprovedParser(accountId: string, signature: string) {
  const db = getDb();
  const row = db
    .select({
      id: parsers.id,
      version: parsers.version,
      prompt: parsers.prompt,
      spec: parsers.spec,
      headerSignature: parsers.headerSignature,
      model: parsers.model,
    })
    .from(parsers)
    .where(
      and(
        eq(parsers.accountId, accountId),
        eq(parsers.status, "approved"),
        eq(parsers.headerSignature, signature),
      ),
    )
    .orderBy(desc(parsers.version))
    .limit(1)
    .get();
  if (!row) return null;
  return {
    ...row,
    spec: JSON.parse(row.spec),
  };
}
