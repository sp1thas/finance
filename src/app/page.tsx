import Link from "next/link";
import { count, desc, eq, sql } from "drizzle-orm";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { getDb } from "@/db";
import { accounts, statements, transactions } from "@/db/schema";
import { Badge, ButtonLink, Card, CardBody, CardHeader, EmptyState, PageHeader, Stat } from "@/components/ui/primitives";
import { OnboardingChecklist } from "@/components/onboarding-checklist";
import { getFormat, getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n/translate";
import { onboardingStatus } from "@/lib/server/onboarding";
import { loadUnreviewedClusters } from "@/lib/server/review";
import { aiReady } from "@/lib/settings";

export const dynamic = "force-dynamic";

const LOOP_STEPS: MessageKey<"overview">[] = ["step1", "step2", "step3", "step4", "step5"];

export default async function DashboardPage() {
  const t = await getT("overview");
  const fmt = await getFormat();
  const statementStatus = (status: string) => {
    const key = `statementStatus.${status}`;
    return t.has(key) ? t(key as MessageKey<"overview">) : status;
  };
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
        <PageHeader eyebrow="Pennyloom" title={t("welcomeTitle")} description={t("welcomeDescription")} />
        {checklist}
        <EmptyState
          title={t("emptyTitle")}
          description={t("emptyDescription")}
          action={
            <ButtonLink href="/import" variant="primary">
              {t("importStatement")}
            </ButtonLink>
          }
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={`${t("summary", {
          transactions: t("transactions", { count: total }),
          accounts: t("accounts", { count: accountCount }),
        })} ${awaiting > 0 ? t("stillOpen", { count: awaiting }) : t("allDecided")}`}
        actions={
          <>
            <ButtonLink href="/review" variant={awaiting > 0 ? "primary" : "secondary"}>
              {awaiting > 0 ? t("reviewCount", { count: awaiting }) : t("review")}
            </ButtonLink>
            <ButtonLink href="/import">{t("import")}</ButtonLink>
          </>
        }
      />

      {checklist}

      {!hasKey ? (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-warn/25 bg-warn-dim/50 px-4 py-3 text-[13px] text-warn">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            {t.rich("noModel", {
              settings: (
                <Link href="/settings" className="underline underline-offset-2">
                  {t("settingsLink")}
                </Link>
              ),
            })}
          </p>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label={t("waiting")}
          value={awaiting}
          hint={total > 0 ? t("ofLedger", { percent: fmt.percent(awaiting / total) }) : t("nothingYet")}
          tone={awaiting > 0 ? "warn" : "default"}
        />
        <Stat
          label={t("approved")}
          value={statusCount("approved")}
          hint={sums?.ai ? t("suggestedByAi", { count: Number(sums.ai) }) : t("decidedByYou")}
          tone="accent"
        />
        <Stat label={t("spent")} value={fmt.moneyRounded(Number(sums?.spend ?? 0))} hint={t("spentHint")} />
        <Stat label={t("received")} value={fmt.moneyRounded(Number(sums?.income ?? 0))} hint={t("receivedHint")} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader
            title={t("merchantsTitle")}
            description={t("merchantsDescription")}
            actions={
              <ButtonLink href="/review" size="sm">
                {t("openReview")}
              </ButtonLink>
            }
          />
          {clusters.length === 0 ? (
            <CardBody>
              <p className="py-6 text-center text-[13px] text-muted">{t("noMerchants")}</p>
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
                  <div className="tnum text-[13px] text-muted">{fmt.money(cluster.netCents)}</div>
                  <ArrowRight className="h-3.5 w-3.5 text-faint" />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader title={t("recentImports")} />
            {recent.length === 0 ? (
              <CardBody>
                <p className="text-[13px] text-muted">{t("noStatements")}</p>
              </CardBody>
            ) : (
              <ul className="divide-y divide-line">
                {recent.map((row) => (
                  <li key={row.id} className="px-5 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="min-w-0 truncate text-[13px] text-ink">{row.filename}</span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {row.isDemo ? <Badge tone="info">{t("demo")}</Badge> : null}
                        <Badge tone={row.status === "imported" ? "accent" : "neutral"}>
                          {statementStatus(row.status)}
                        </Badge>
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[12px] text-faint">
                      <span>
                        {row.org} · {row.person} · {row.type}
                      </span>
                      <span className="tnum">
                        {row.rowCount > 0 ? `${t("rows", { count: row.rowCount })} · ` : ""}
                        {fmt.date(row.createdAt)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title={t("loopTitle")} description={t("loopDescription")} />
            <CardBody>
              <ol className="space-y-2.5 text-[13px] text-muted">
                {LOOP_STEPS.map((key) => t(key)).map((step, index) => (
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
