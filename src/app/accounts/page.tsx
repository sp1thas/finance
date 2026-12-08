import { DeleteStatementButton } from "./delete-statement";
import { StatementBalancesEditor } from "./statement-balances";
import { DemoControls } from "@/components/demo-controls";
import { Badge, ButtonLink, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui/primitives";
import { displayDate, money, plural } from "@/lib/format";
import type { StatementReconciliation } from "@/lib/reconcile";
import { loadAccountsOverview, type AccountOverview } from "@/lib/server/accounts";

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
                actions={<AccountBalance account={account} />}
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
                        {statement.status === "imported" ? (
                          <div className="mt-1 space-y-1">
                            <StatementBalancesEditor
                              statementId={statement.id}
                              currency={account.currency}
                              initial={{
                                openingCents: statement.openingBalanceCents,
                                closingCents: statement.closingBalanceCents,
                                source: statement.balanceSource,
                              }}
                            />
                            {statement.reconciliation ? (
                              <ReconciliationNote result={statement.reconciliation} currency={account.currency} />
                            ) : null}
                          </div>
                        ) : null}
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

/** The account's latest known balance and how many reconciliation problems it has. */
function AccountBalance({ account }: { account: AccountOverview }) {
  const result = account.reconciliation;
  if (!result) return null;
  const problems = result.mismatches + result.gaps;
  return (
    <div className="flex flex-col items-end gap-1 text-right">
      {result.balanceCents !== null ? (
        <span className="text-[13px] text-ink tnum">
          Balance {money(result.balanceCents, account.currency)}
          <span className="text-faint"> on {displayDate(result.balanceDate)}</span>
        </span>
      ) : null}
      {problems > 0 ? (
        <Badge tone="warn">{plural(problems, "balance problem")}</Badge>
      ) : result.statements.some((statement) => statement.status === "ok") ? (
        <Badge tone="accent">Balances match</Badge>
      ) : null}
    </div>
  );
}

/** One statement's reconciliation: what its rows add up to against its balances, and any gap before it. */
function ReconciliationNote({ result, currency }: { result: StatementReconciliation; currency: string }) {
  const notes: { text: string; warn: boolean }[] = [];
  if (result.status === "ok") {
    notes.push({ text: "Transactions match the balance change", warn: false });
  } else if (result.status === "mismatch" && result.differenceCents !== null && result.expectedChangeCents !== null) {
    notes.push({
      text: `Transactions add up to ${money(result.movementCents, currency)}, but the balance changed by ${money(result.expectedChangeCents, currency)} (off by ${money(result.differenceCents, currency)})`,
      warn: true,
    });
  }
  if (result.gapCents !== null && result.gapCents !== 0) {
    notes.push({
      text: `Opening balance differs from the previous closing balance by ${money(result.gapCents, currency)}`,
      warn: true,
    });
  }
  if (result.overlapsPrevious && result.openingCents !== null) {
    notes.push({ text: "Dates overlap the previous statement, so the two are not compared", warn: false });
  }
  if (result.runningBalanceCents !== null && result.closingCents === null) {
    notes.push({ text: `Running balance ${money(result.runningBalanceCents, currency)}`, warn: false });
  }
  if (notes.length === 0) return null;
  return (
    <ul className="space-y-0.5 text-[12px]">
      {notes.map((note) => (
        <li key={note.text} className={note.warn ? "text-warn" : "text-faint"}>
          {note.text}
        </li>
      ))}
    </ul>
  );
}
