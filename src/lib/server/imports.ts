import { and, desc, eq, max } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, parsers, statements } from "@/db/schema";
import { fileHash } from "@/lib/dedup";
import { PublicError } from "@/lib/errors";
import { importParsedRows, type ImportReport } from "@/lib/import";
import { fileToCsv, type IngestOptions, type IngestResult } from "@/lib/ingest/file-to-csv";
import { ulid } from "@/lib/ids";
import { applyParserSpec, hasBlockingAnomalies, type Anomaly } from "@/lib/parser/apply";
import { guessSpec } from "@/lib/parser/guess";
import { headerSignature, parserSpecSchema, type ParserSpec } from "@/lib/parser/spec";
import { autofillStatementBalances, type StatementBalances } from "@/lib/server/balances";

/**
 * The upload and import steps shared by the route handlers and the demo data
 * loader, so the demo runs through exactly the code a real statement does.
 */

export type ApprovedParser = {
  id: string;
  version: number;
  prompt: string;
  spec: ParserSpec;
  headerSignature: string;
  model: string | null;
};

export function findApprovedParser(accountId: string, signature: string): ApprovedParser | null {
  const row = getDb()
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
  return { ...row, spec: JSON.parse(row.spec) as ParserSpec };
}

/**
 * A parser imported from a file (empty header signature, still a draft) that
 * reads this upload cleanly. The wizard proposes it; importing with it is the
 * owner's approval and stores a version with the real header signature.
 */
export function findImportedParser(accountId: string, raw: string): (ApprovedParser & { imported: true }) | null {
  const rows = getDb()
    .select({
      id: parsers.id,
      version: parsers.version,
      prompt: parsers.prompt,
      spec: parsers.spec,
      headerSignature: parsers.headerSignature,
      model: parsers.model,
    })
    .from(parsers)
    .where(and(eq(parsers.accountId, accountId), eq(parsers.status, "draft"), eq(parsers.headerSignature, "")))
    .orderBy(desc(parsers.version))
    .all();
  for (const row of rows) {
    let spec: ParserSpec;
    try {
      const parsed = parserSpecSchema.safeParse(JSON.parse(row.spec));
      if (!parsed.success) continue;
      spec = parsed.data;
    } catch {
      continue;
    }
    const result = applyParserSpec(raw, spec);
    if (result.transactions.length > 0 && !hasBlockingAnomalies(result)) return { ...row, spec, imported: true };
  }
  return null;
}

function proposedParser(accountId: string, signature: string, raw: string) {
  return findApprovedParser(accountId, signature) ?? findImportedParser(accountId, raw);
}

function guessPayload(raw: string) {
  const guess = guessSpec(raw);
  return {
    guess,
    payload: {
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
    },
  };
}

/** Converts the bytes to CSV, mapping unexpected library errors to one safe message. */
export async function convertUpload(buffer: Buffer, filename: string, options: IngestOptions = {}): Promise<IngestResult> {
  try {
    return await fileToCsv(buffer, filename, options);
  } catch (error) {
    if (error instanceof PublicError) throw error;
    console.error("[import] could not read the uploaded file", error);
    throw new PublicError("Could not read that file. Is it a CSV or a valid .xlsx workbook?", 422);
  }
}

/**
 * Stores converted CSV as an `uploaded` statement and returns the guessed spec,
 * or points at the existing statement when the same content was uploaded before.
 */
export function storeStatement(input: {
  accountId: string;
  filename: string;
  converted: IngestResult;
  isDemo?: boolean;
}) {
  const db = getDb();
  const raw = input.converted.csv;
  if (!raw.trim()) throw new PublicError("The file is empty");

  const hash = fileHash(raw);
  const existing = db.select().from(statements).where(eq(statements.fileHash, hash)).get();
  if (existing) {
    const { guess, payload } = guessPayload(existing.raw);
    return {
      duplicate: true,
      statementId: existing.id,
      alreadyImported: existing.status === "imported",
      accountId: existing.accountId,
      filename: existing.filename,
      source: input.converted.source,
      sheetName: input.converted.sheetName ?? null,
      sheets: input.converted.sheets ?? [],
      encoding: input.converted.encoding ?? null,
      ...payload,
      approvedParser: proposedParser(existing.accountId, guess.signature, existing.raw),
    };
  }

  const { guess, payload } = guessPayload(raw);
  const statement = {
    id: ulid(),
    accountId: input.accountId,
    filename: input.filename || "statement.csv",
    fileHash: hash,
    raw,
    rowCount: 0,
    status: "uploaded",
    isDemo: input.isDemo ?? false,
    createdAt: new Date().toISOString(),
  };
  db.insert(statements).values(statement).run();

  return {
    duplicate: false,
    alreadyImported: false,
    statementId: statement.id,
    accountId: input.accountId,
    filename: statement.filename,
    source: input.converted.source,
    sheetName: input.converted.sheetName ?? null,
    sheets: input.converted.sheets ?? [],
    encoding: input.converted.encoding ?? null,
    ...payload,
    approvedParser: proposedParser(input.accountId, guess.signature, raw),
  };
}

/** The parser cannot be trusted on this file; carries what the wizard shows. */
export class ImportBlockedError extends PublicError {
  constructor(
    readonly anomalies: Anomaly[],
    readonly stats: ReturnType<typeof applyParserSpec>["stats"],
  ) {
    super("The parser cannot be trusted on this file yet", 422);
  }
}

export type ImportOutcome = {
  report: ImportReport;
  parserId: string;
  version: number;
  stats: ReturnType<typeof applyParserSpec>["stats"];
  /** Opening and closing balance, read from the file's balance column when it is consistent. */
  balances: StatementBalances;
};

/**
 * Approves the parser (reusing an identical approved one) and imports the
 * statement deterministically with it.
 */
export function importStatement(input: { statementId: string; prompt: string; spec: ParserSpec }): ImportOutcome {
  const db = getDb();

  const statement = db.select().from(statements).where(eq(statements.id, input.statementId)).get();
  if (!statement) throw new PublicError("Statement not found", 404);
  if (statement.status === "imported") throw new PublicError("This file has already been imported", 409);

  const account = db.select().from(accounts).where(eq(accounts.id, statement.accountId)).get();
  if (!account) throw new PublicError("Account not found", 404);

  const parsed = applyParserSpec(statement.raw, input.spec);
  if (hasBlockingAnomalies(parsed)) throw new ImportBlockedError(parsed.anomalies, parsed.stats);

  const signature = headerSignature(parsed.header);
  const serialized = JSON.stringify(input.spec);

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
    .find((parser) => parser.prompt === input.prompt && parser.spec === serialized);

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
        prompt: input.prompt,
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

  const balances = autofillStatementBalances(statement.id, parsed.transactions);
  return { report, parserId, version, stats: parsed.stats, balances };
}
