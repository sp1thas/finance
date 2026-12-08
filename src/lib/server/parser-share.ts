import { eq, max } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, parsers, statements } from "@/db/schema";
import { PublicError } from "@/lib/errors";
import { ulid } from "@/lib/ids";
import {
  buildParserFile,
  parserFileName,
  readParserFile,
  statementValues,
  type ParserFile,
} from "@/lib/parser/share";
import { parserSpecSchema, type ParserSpec } from "@/lib/parser/spec";
import { redactionNames } from "@/lib/server/redaction";

/**
 * Header signature of a parser that came from a file. It matches no upload by
 * signature; instead the import wizard tries such parsers on a new file (see
 * `findImportedParser`), and the owner's first import with one approves a
 * version with the real signature.
 */
export const IMPORTED_SIGNATURE = "";

function parseSpec(text: string | null): ParserSpec | null {
  if (!text) return null;
  try {
    const parsed = parserSpecSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * The parser as a shareable file. Values to scrub from the prompt come from
 * every statement of the account (read with the spec that imported it, or
 * this one), the header cells the spec does not use, and the owner-entered
 * names that AI redaction also uses.
 */
export function exportParser(id: string): { file: ParserFile; filename: string } {
  const db = getDb();
  const row = db
    .select({ parser: parsers, org: accounts.org })
    .from(parsers)
    .innerJoin(accounts, eq(parsers.accountId, accounts.id))
    .where(eq(parsers.id, id))
    .get();
  if (!row) throw new PublicError("Parser not found", 404);
  const spec = parseSpec(row.parser.spec);
  if (!spec) throw new PublicError("This parser's spec is not valid, so it cannot be exported", 422);

  const values = new Set<string>();
  const statementRows = db
    .select({ raw: statements.raw, spec: parsers.spec })
    .from(statements)
    .leftJoin(parsers, eq(statements.parserId, parsers.id))
    .where(eq(statements.accountId, row.parser.accountId))
    .all();
  for (const statement of statementRows) {
    for (const value of statementValues(statement.raw, parseSpec(statement.spec) ?? spec)) values.add(value);
  }
  const used = new Set(Object.values(spec.columns).filter((value): value is string => Boolean(value)));
  try {
    const header = JSON.parse(row.parser.sampleHeader) as unknown;
    if (Array.isArray(header)) {
      for (const cell of header) {
        if (typeof cell === "string" && cell.trim().length >= 4 && !used.has(cell.trim())) values.add(cell.trim());
      }
    }
  } catch {
    // A malformed sample header is simply not used; it is never exported either way.
  }

  const file = buildParserFile(
    { name: `${row.org} statement`, prompt: row.parser.prompt, spec },
    { values: [...values], names: redactionNames() },
  );
  return { file, filename: parserFileName(row.org, row.parser.version) };
}

/** Adds a parser file to an account as a draft, after validating it. */
export function importParserFile(accountId: string, text: string) {
  const db = getDb();
  const account = db.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, accountId)).get();
  if (!account) throw new PublicError("Unknown account", 404);
  const file = readParserFile(text);

  const highest = db.select({ version: max(parsers.version) }).from(parsers).where(eq(parsers.accountId, accountId)).get();
  const parser = {
    id: ulid(),
    accountId,
    version: (highest?.version ?? 0) + 1,
    prompt: file.prompt,
    spec: JSON.stringify(file.spec),
    headerSignature: IMPORTED_SIGNATURE,
    sampleHeader: "[]",
    status: "draft",
    model: null,
    notes: file.name ? `Imported from a parser file: ${file.name}` : "Imported from a parser file",
    createdAt: new Date().toISOString(),
  };
  db.insert(parsers).values(parser).run();
  return { id: parser.id, accountId, version: parser.version, status: parser.status, prompt: file.prompt, spec: file.spec };
}
