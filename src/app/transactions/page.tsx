import type { Metadata } from "next";
import { Filters, TransactionsTable } from "./table";
import { PageHeader, ButtonLink } from "@/components/ui/primitives";
import { accountLabel, loadAccounts, loadCategories, terminalCategories } from "@/lib/server/categories";
import { findDuplicateGroups, searchTransactions } from "@/lib/server/transactions";
import { DuplicatesPanel } from "./duplicates";
import { getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("transactions");
  return { title: t("metaTitle") };
}

const PAGE_SIZE = 50;

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const t = await getT("transactions");
  const value = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");

  const filters: Filters = {
    q: value("q"),
    status: value("status") || "all",
    source: value("source") || "all",
    accountId: value("accountId"),
    person: value("person"),
    category: value("category"),
    vendor: value("vendor"),
    from: value("from"),
    to: value("to"),
    page: Math.max(1, Number(value("page")) || 1),
  };
  const showDuplicates = value("dupes") === "1";

  const rows = searchTransactions({
    q: filters.q || undefined,
    status: filters.status,
    source: filters.source,
    accountId: filters.accountId || undefined,
    person: filters.person || undefined,
    category: filters.category || undefined,
    vendor: filters.vendor || undefined,
    from: filters.from || undefined,
    to: filters.to || undefined,
    limit: PAGE_SIZE,
    offset: (filters.page - 1) * PAGE_SIZE,
  }).map((row) => ({
    id: row.id,
    postedAt: row.postedAt,
    description: row.description,
    counterparty: row.counterparty,
    vendor: row.vendor,
    amountCents: row.amountCents,
    currency: row.currency,
    categoryPath: row.categoryPath,
    confidence: row.confidence,
    status: row.status,
    accountLabel: row.accountLabel,
    source: row.source,
  }));

  const accounts = loadAccounts();
  const accountOptions = accounts.map((account) => ({ id: account.id, label: accountLabel(account) }));
  const persons = [...new Set(accounts.map((account) => account.person))].sort();
  const categories = terminalCategories();
  const categoryOptions = loadCategories()
    .filter((row) => row.depth <= 1)
    .map((row) => ({ path: row.path, label: row.path.split(":").slice(1).join(" › ") || row.name }));

  const duplicateGroups = showDuplicates
    ? findDuplicateGroups({
        q: filters.q || undefined,
        status: filters.status,
        accountId: filters.accountId || undefined,
        person: filters.person || undefined,
        category: filters.category || undefined,
        vendor: filters.vendor || undefined,
        from: filters.from || undefined,
        to: filters.to || undefined,
      })
    : [];

  const hrefFor = (extra: Record<string, string>) => {
    const search = new URLSearchParams();
    const base: Record<string, string> = {
      q: filters.q,
      status: filters.status !== "all" ? filters.status : "",
      accountId: filters.accountId,
      person: filters.person,
      category: filters.category,
      vendor: filters.vendor,
      from: filters.from,
      to: filters.to,
    };
    for (const [key, entry] of Object.entries({ ...base, ...extra })) {
      if (entry) search.set(key, entry);
    }
    const query = search.toString();
    return query ? `/transactions?${query}` : "/transactions";
  };

  return (
    <>
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          <>
            <ButtonLink href={showDuplicates ? hrefFor({}) : hrefFor({ dupes: "1" })}>
              {showDuplicates ? t("hideDuplicates") : t("findDuplicates")}
            </ButtonLink>
            <ButtonLink href="/export">{t("exportCsv")}</ButtonLink>
          </>
        }
      />
      {showDuplicates ? <DuplicatesPanel groups={duplicateGroups} /> : null}
      <TransactionsTable
        rows={rows}
        categories={categories}
        accounts={accountOptions}
        persons={persons}
        categoryOptions={categoryOptions}
        filters={filters}
      />
    </>
  );
}
