import { and, count, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { transactions } from "@/db/schema";
import { ReviewQueue } from "./queue";
import { PageHeader, ButtonLink } from "@/components/ui/primitives";
import { accountLabel, loadAccounts, terminalCategories } from "@/lib/server/categories";
import { decodeReviewCursor, encodeReviewCursor, loadReviewPage } from "@/lib/server/transactions";
import { loadUnreviewedClusters } from "@/lib/server/review";
import { getSettings, aiReady } from "@/lib/settings";
import { getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const value = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");

  const accountId = value("account");
  const after = decodeReviewCursor(value("after") || undefined);
  const before = decodeReviewCursor(value("before") || undefined);

  const settings = getSettings();
  const db = getDb();
  const accounts = loadAccounts();

  const page = loadReviewPage(settings.reviewBatchSize, accountId || undefined, { after, before });
  const items = page.items.map((item) => ({
    id: item.id,
    postedAt: item.postedAt,
    description: item.description,
    counterparty: item.counterparty,
    vendor: item.vendor,
    amountCents: item.amountCents,
    currency: item.currency,
    categoryPath: item.categoryPath,
    confidence: item.confidence,
    reason: item.reason,
    status: item.status,
    source: item.source,
    accountLabel: item.accountLabel,
  }));

  const categories = terminalCategories();
  const clusters = loadUnreviewedClusters(2000, accountId || undefined)
    .slice(0, 8)
    .map((cluster) => ({ vendor: cluster.vendor, count: cluster.count, suggestedPath: cluster.suggestedPath }));

  const open = inArray(transactions.status, ["uncategorized", "suggested"]);
  const remaining =
    db
      .select({ value: count() })
      .from(transactions)
      .where(accountId ? and(open, eq(transactions.accountId, accountId)) : open)
      .get()?.value ?? 0;

  const hrefFor = (cursor: { after?: string; before?: string }) => {
    const search = new URLSearchParams();
    if (accountId) search.set("account", accountId);
    if (cursor.after) search.set("after", cursor.after);
    if (cursor.before) search.set("before", cursor.before);
    const query = search.toString();
    return query ? `/review?${query}` : "/review";
  };

  const nextHref = page.next ? hrefFor({ after: encodeReviewCursor(page.next) }) : null;
  const previousHref = page.previous ? hrefFor({ before: encodeReviewCursor(page.previous) }) : null;

  const t = await getT("review");
  const account = accounts.find((row) => row.id === accountId);
  const scope = account ? t("scopeInAccount", { account: accountLabel(account) }) : "";

  return (
    <>
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description", { count: remaining, scope })}
        actions={<ButtonLink href="/import">{t("importMore")}</ButtonLink>}
      />
      <ReviewQueue
        key={`${accountId || "all"}|${value("after")}|${value("before")}`}
        items={items}
        categories={categories}
        clusters={clusters}
        accounts={accounts.map((row) => ({ id: row.id, label: accountLabel(row) }))}
        accountId={accountId}
        nextHref={nextHref}
        previousHref={previousHref}
        hasKey={aiReady()}
      />
    </>
  );
}
