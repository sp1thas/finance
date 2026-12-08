import { DeleteStatementButton } from "./delete-statement";
import { StatementBalancesEditor } from "./statement-balances";
import { DemoControls } from "@/components/demo-controls";
import { Badge, ButtonLink, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui/primitives";
import { getFormat, getT } from "@/lib/i18n/server";
import type { Formatter, MessageKey, Translator } from "@/lib/i18n/translate";
import type { StatementReconciliation } from "@/lib/reconcile";
import { loadAccountsOverview, type AccountOverview } from "@/lib/server/accounts";

export const dynamic = "force-dynamic";

export default async function AccountsPage() {
  const t = await getT("accounts");
  const tc = await getT("common");
  const fmt = await getFormat();
  const accounts = loadAccountsOverview();
  const demoLoaded = accounts.some((account) => account.isDemo);

  return (
    <>
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          accounts.length > 0 ? (
            <>
              <DemoControls loaded={demoLoaded} />
              <ButtonLink href="/import" variant="primary" size="sm">
                {t("importStatement")}
              </ButtonLink>
            </>
          ) : null
        }
      />

      {accounts.length === 0 ? (
        <EmptyState
          title={t("emptyTitle")}
          description={t("emptyDescription")}
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <ButtonLink href="/import" variant="primary" size="sm">
                {t("importStatement")}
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
                    {account.isDemo ? <Badge tone="info">{t("demo")}</Badge> : null}
                  </span>
                }
                description={t("accountSummary", {
                  currency: account.currency,
                  transactions: tc("transactionCount", { count: account.transactionCount }),
                  statements: t("statementCount", { count: account.statements.length }),
                })}
                actions={<AccountBalance account={account} t={t} fmt={fmt} />}
              />
              {account.statements.length === 0 ? (
                <p className="px-5 py-4 text-[13px] text-muted">{t("noStatements")}</p>
              ) : (
                <ul className="divide-y divide-line">
                  {account.statements.map((statement) => (
                    <li key={statement.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[13px] text-ink">{statement.filename}</span>
                          {statement.isDemo ? <Badge tone="info">{t("demo")}</Badge> : null}
                          <Badge tone={statement.status === "imported" ? "accent" : "neutral"}>
                            {STATEMENT_STATUS[statement.status] ? t(STATEMENT_STATUS[statement.status]) : statement.status}
                          </Badge>
                        </div>
                        <div className="mt-0.5 text-[12px] text-faint tnum">
                          {t("inLedger", { transactions: tc("transactionCount", { count: statement.transactionCount }) })}
                          {statement.rowCount > 0
                            ? t("fromRows", { rows: tc("rowCount", { count: statement.rowCount }) })
                            : ""}{" "}
                          · {fmt.date(statement.importedAt ?? statement.createdAt)}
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
                              <ReconciliationNote
                                result={statement.reconciliation}
                                currency={account.currency}
                                t={t}
                                fmt={fmt}
                              />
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
type AccountsT = Translator<"accounts">;

const STATEMENT_STATUS: Record<string, MessageKey<"accounts">> = {
  imported: "statementStatus.imported",
  uploaded: "statementStatus.uploaded",
};

function AccountBalance({ account, t, fmt }: { account: AccountOverview; t: AccountsT; fmt: Formatter }) {
  const result = account.reconciliation;
  if (!result) return null;
  const problems = result.mismatches + result.gaps;
  return (
    <div className="flex flex-col items-end gap-1 text-right">
      {result.balanceCents !== null ? (
        <span className="text-[13px] text-ink tnum">
          {t("balanceOn", { amount: fmt.money(result.balanceCents, account.currency) })}
          <span className="text-faint">{t("onDate", { date: fmt.date(result.balanceDate) })}</span>
        </span>
      ) : null}
      {problems > 0 ? (
        <Badge tone="warn">{t("balanceProblem", { count: problems })}</Badge>
      ) : result.statements.some((statement) => statement.status === "ok") ? (
        <Badge tone="accent">{t("balancesMatch")}</Badge>
      ) : null}
    </div>
  );
}

/** One statement's reconciliation: what its rows add up to against its balances, and any gap before it. */
function ReconciliationNote({
  result,
  currency,
  t,
  fmt,
}: {
  result: StatementReconciliation;
  currency: string;
  t: AccountsT;
  fmt: Formatter;
}) {
  const money = (cents: number) => fmt.money(cents, currency);
  const notes: { text: string; warn: boolean }[] = [];
  if (result.status === "ok") {
    notes.push({ text: t("reconcileOk"), warn: false });
  } else if (result.status === "mismatch" && result.differenceCents !== null && result.expectedChangeCents !== null) {
    notes.push({
      text: t("reconcileMismatch", {
        movement: money(result.movementCents),
        expected: money(result.expectedChangeCents),
        difference: money(result.differenceCents),
      }),
      warn: true,
    });
  }
  if (result.gapCents !== null && result.gapCents !== 0) {
    notes.push({
      text: t("reconcileGap", { gap: money(result.gapCents) }),
      warn: true,
    });
  }
  if (result.overlapsPrevious && result.openingCents !== null) {
    notes.push({ text: t("reconcileOverlap"), warn: false });
  }
  if (result.runningBalanceCents !== null && result.closingCents === null) {
    notes.push({ text: t("runningBalance", { amount: money(result.runningBalanceCents) }), warn: false });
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
