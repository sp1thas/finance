import { DeleteStatementButton } from "./delete-statement";
import { DemoControls } from "@/components/demo-controls";
import { Badge, ButtonLink, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui/primitives";
import { displayDate, plural } from "@/lib/format";
import { loadAccountsOverview } from "@/lib/server/accounts";

export const dynamic = "force-dynamic";

export default function AccountsPage() {
  const accounts = loadAccountsOverview();
  const demoLoaded = accounts.some((account) => account.isDemo);

  return (
    <>
      <PageHeader
        eyebrow="Accounts"
        title="Where the statements come from"
        description="One account per organisation, person and account type. Each statement you upload is kept with the account it belongs to; deleting one undoes its import."
        actions={
          accounts.length > 0 ? (
            <>
              <DemoControls loaded={demoLoaded} />
              <ButtonLink href="/import" variant="primary" size="sm">
                Import a statement
              </ButtonLink>
            </>
          ) : null
        }
      />

      {accounts.length === 0 ? (
        <EmptyState
          title="No accounts yet"
          description="An account is created with your first import: organisation, person and account type. Or load the demo data to try the whole flow on synthetic statements, without a bank file or an API key."
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <ButtonLink href="/import" variant="primary" size="sm">
                Import a statement
              </ButtonLink>
              <DemoControls loaded={false} />
            </div>
          }
        />
      ) : (
        <div className="space-y-4">
          {accounts.map((account) => (
            <Card key={account.id}>
              <CardHeader
                title={
                  <span className="flex items-center gap-2">
                    {account.org} · {account.person} · {account.type}
                    {account.isDemo ? <Badge tone="info">Demo</Badge> : null}
                  </span>
                }
                description={`${account.currency} · ${plural(account.transactionCount, "transaction")} · ${plural(account.statements.length, "statement")}`}
              />
              {account.statements.length === 0 ? (
                <p className="px-5 py-4 text-[13px] text-muted">No statements uploaded to this account yet.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {account.statements.map((statement) => (
                    <li key={statement.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[13px] text-ink">{statement.filename}</span>
                          {statement.isDemo ? <Badge tone="info">Demo</Badge> : null}
                          <Badge tone={statement.status === "imported" ? "accent" : "neutral"}>{statement.status}</Badge>
                        </div>
                        <div className="mt-0.5 text-[12px] text-faint tnum">
                          {plural(statement.transactionCount, "transaction")} in the ledger
                          {statement.rowCount > 0 ? ` from ${plural(statement.rowCount, "row")}` : ""} ·{" "}
                          {displayDate(statement.importedAt ?? statement.createdAt)}
                        </div>
                      </div>
                      <DeleteStatementButton
                        statementId={statement.id}
                        filename={statement.filename}
                        transactionCount={statement.transactionCount}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
