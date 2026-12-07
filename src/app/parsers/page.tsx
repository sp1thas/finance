import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, parsers, statements } from "@/db/schema";
import { ParsersManager } from "./manager";
import { PageHeader } from "@/components/ui/primitives";
import { accountLabel } from "@/lib/server/categories";

export const dynamic = "force-dynamic";

export default function ParsersPage() {
  const db = getDb();

  const rows = db
    .select({ parser: parsers, account: accounts })
    .from(parsers)
    .innerJoin(accounts, eq(parsers.accountId, accounts.id))
    .orderBy(desc(parsers.createdAt))
    .all();

  const statementRows = db
    .select({
      id: statements.id,
      accountId: statements.accountId,
      filename: statements.filename,
      createdAt: statements.createdAt,
    })
    .from(statements)
    .orderBy(desc(statements.createdAt))
    .all();

  const latest = new Map<string, { id: string; filename: string }>();
  for (const statement of statementRows) {
    if (!latest.has(statement.accountId)) {
      latest.set(statement.accountId, { id: statement.id, filename: statement.filename });
    }
  }

  const parserRows = rows.map(({ parser, account }) => ({
    id: parser.id,
    accountId: parser.accountId,
    accountLabel: accountLabel(account),
    version: parser.version,
    status: parser.status,
    prompt: parser.prompt,
    spec: JSON.parse(parser.spec) as Record<string, unknown>,
    model: parser.model,
    createdAt: parser.createdAt,
    headerSignature: parser.headerSignature,
    testStatementId: latest.get(parser.accountId)?.id ?? null,
    statementLabel: latest.get(parser.accountId)?.filename ?? null,
  }));

  return (
    <>
      <PageHeader
        eyebrow="Parsers"
        title="No bank code, only prompts"
        description="Each account has a versioned parser: a prose prompt you can edit and a spec that runs deterministically. Nothing here is a Python class per bank."
      />
      <ParsersManager parsers={parserRows} />
    </>
  );
}
