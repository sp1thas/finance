import Link from "next/link";
import { count, desc, eq, sql } from "drizzle-orm";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { getDb } from "@/db";
import { accounts, statements, transactions } from "@/db/schema";
import { Badge, ButtonLink, Card, CardBody, CardHeader, EmptyState, PageHeader, Stat } from "@/components/ui/primitives";
import { money, moneyRounded, displayDate, percent, plural } from "@/lib/format";
import { OnboardingChecklist } from "@/components/onboarding-checklist";
import { onboardingStatus } from "@/lib/server/onboarding";
import { loadUnreviewedClusters } from "@/lib/server/review";
import { aiReady } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default function DashboardPage() {
  const db = getDb();

  const statusRows = db
    .select({ status: transactions.status, value: count() })
    .from(transactions)
    .groupBy(transactions.status)
    .all();
  const statusCount = (status: string) =>
    statusRows.filter((row) => row.status === status).reduce((total, row) => total + Number(row.value), 0);
  const total = statusRows.reduce((sum, row) => sum + Number(row.value), 0);
  const awaiting = statusCount("uncategorized") + statusCount("suggested");

  const sums = db
    .select({
      income: sql<number>`coalesce(sum(case when ${transactions.amountCents} > 0 and ${transactions.status} = 'approved' and ${transactions.transferId} is null then ${transactions.amountCents} else 0 end), 0)`,
      spend: sql<number>`coalesce(sum(case when ${transactions.amountCents} < 0 and ${transactions.status} = 'approved' and ${transactions.transferId} is null then -${transactions.amountCents} else 0 end), 0)`,
      ai: sql<number>`coalesce(sum(case when ${transactions.source} = 'ai' then 1 else 0 end), 0)`,
    })
    .from(transactions)
    .get();

  const recent = db
    .select({
      id: statements.id,
      filename: statements.filename,
      status: statements.status,
      rowCount: statements.rowCount,
      createdAt: statements.createdAt,
      isDemo: statements.isDemo,
      org: accounts.org,
      person: accounts.person,
      type: accounts.type,
    })
    .from(statements)
    .innerJoin(accounts, eq(statements.accountId, accounts.id))
    .orderBy(desc(statements.createdAt))
    .limit(6)
    .all();

  const clusters = loadUnreviewedClusters().slice(0, 6);
  const accountCount = db.select({ value: count() }).from(accounts).get()?.value ?? 0;
  const hasKey = aiReady();
  const onboarding = onboardingStatus();
  const checklist =
    !onboarding.complete || onboarding.demoLoaded ? <OnboardingChecklist status={onboarding} /> : null;

  if (total === 0 && accountCount === 0) {
    return (
      <>
        <PageHeader
          eyebrow="Pennyloom"
          title="Parse a statement, then teach the ledger your taste"
          description="Upload a CSV with a little context. An LLM writes the parser as a prompt you can read and edit, the app dedupes by transaction id, and every categorisation you make can become a rule."
        />
        {checklist}
        <EmptyState
          title="Nothing imported yet"
          description="Create your first account and drop in a statement, or load the demo data above. Parsing works without an API key; the AI refinement and categorisation need one."
          action={<ButtonLink href="/import" variant="primary">Import a statement</ButtonLink>}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Overview"
        title="The ledger so far"
        description={`${plural(total, "transaction")} across ${plural(accountCount, "account")}. ${awaiting > 0 ? `${awaiting} still need a decision.` : "Everything has been decided."}`}
        actions={
          <>
            <ButtonLink href="/review" variant={awaiting > 0 ? "primary" : "secondary"}>
              Review{awaiting > 0 ? ` ${awaiting}` : ""}
            </ButtonLink>
            <ButtonLink href="/import">Import</ButtonLink>
          </>
        }
      />

      {checklist}

      {!hasKey ? (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-warn/25 bg-warn-dim/50 px-4 py-3 text-[13px] text-warn">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            No model access yet. Uploading, parsing, rules and manual categorisation all work. AI parser drafts and
            auto-categorisation need a key, or a local OpenAI-compatible endpoint such as Ollama, in{" "}
            <Link href="/settings" className="underline underline-offset-2">
              Settings
            </Link>
            .
          </p>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Waiting for you"
          value={awaiting}
          hint={total > 0 ? `${percent(awaiting / total)} of the ledger` : "Nothing yet"}
          tone={awaiting > 0 ? "warn" : "default"}
        />
        <Stat
          label="Approved"
          value={statusCount("approved")}
          hint={`${sums?.ai ? `${sums.ai} suggested by AI` : "All decided by you or your rules"}`}
          tone="accent"
        />
        <Stat label="Spent" value={moneyRounded(Number(sums?.spend ?? 0))} hint="Approved outflows" />
        <Stat label="Received" value={moneyRounded(Number(sums?.income ?? 0))} hint="Approved inflows" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader
            title="Merchants waiting for a decision"
            description="One decision can settle a whole cluster. The widening prompt turns it into a rule."
            actions={
              <ButtonLink href="/review" size="sm">
                Open review
              </ButtonLink>
            }
          />
          {clusters.length === 0 ? (
            <CardBody>
              <p className="py-6 text-center text-[13px] text-muted">
                No unreviewed merchants. Import a statement or run AI suggestions.
              </p>
            </CardBody>
          ) : (
            <ul className="divide-y divide-line">
              {clusters.map((cluster) => (
                <li key={cluster.vendor} className="flex items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-medium text-ink">{cluster.vendor}</span>
                      <Badge>{cluster.count}</Badge>
                    </div>
                    <div className="mt-0.5 truncate text-[12px] text-faint">
                      {cluster.suggestedPath ? cluster.suggestedPath.split(":").slice(1).join(" › ") : cluster.sampleDescription}
                    </div>
                  </div>
                  <div className="tnum text-[13px] text-muted">{money(cluster.netCents)}</div>
                  <ArrowRight className="h-3.5 w-3.5 text-faint" />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader title="Recent imports" />
            {recent.length === 0 ? (
              <CardBody>
                <p className="text-[13px] text-muted">No statements yet.</p>
              </CardBody>
            ) : (
              <ul className="divide-y divide-line">
                {recent.map((row) => (
                  <li key={row.id} className="px-5 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="min-w-0 truncate text-[13px] text-ink">{row.filename}</span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {row.isDemo ? <Badge tone="info">Demo</Badge> : null}
                        <Badge tone={row.status === "imported" ? "accent" : "neutral"}>{row.status}</Badge>
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[12px] text-faint">
                      <span>
                        {row.org} · {row.person} · {row.type}
                      </span>
                      <span className="tnum">
                        {row.rowCount > 0 ? `${row.rowCount} rows · ` : ""}
                        {displayDate(row.createdAt)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title="Close the loop" description="The workflow is deliberately short." />
            <CardBody>
              <ol className="space-y-2.5 text-[13px] text-muted">
                {[
                  "Upload a CSV with the account context and any notes.",
                  "Approve the generated parser after checking the preview.",
                  "Run suggestions, then approve or override in the queue.",
                  "Accept the widening prompt to turn one decision into a rule.",
                  "Export one CSV with stable ids.",
                ].map((step, index) => (
                  <li key={step} className="flex gap-2.5">
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-line bg-panel2 text-[11px] text-faint">
                      {index + 1}
                    </span>
                    <span className="leading-relaxed">{step}</span>
                  </li>
                ))}
              </ol>
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
