import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, CircleAlert, Download, Sparkles } from "lucide-react";
import { CategoryChart, type CategoryChartRow } from "@/components/charts/category-chart";
import { SpendChart } from "@/components/charts/spend-chart";
import {
  Badge,
  ButtonLink,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Input,
  PageHeader,
  Select,
  Stat,
} from "@/components/ui/primitives";
import { cn } from "@/lib/cn";
import { displayDate, money, percent, plural } from "@/lib/format";
import {
  aggregate,
  previousRange,
  rangePresets,
  SERIES_COLORS,
  type CategoryDepth,
  type Granularity,
  type Scope,
  type StackBy,
} from "@/lib/analytics/aggregate";
import { accountLabel, loadAccounts, loadCategories } from "@/lib/server/categories";
import { earliestTransactionDate, loadAnalyticsRows } from "@/lib/server/analytics";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Analytics · Ledgerlens" };

const GRANULARITIES: { key: Granularity; label: string }[] = [
  { key: "day", label: "Day" },
  { key: "week", label: "Week" },
  { key: "month", label: "Month" },
  { key: "quarter", label: "Quarter" },
  { key: "year", label: "Year" },
];

const DEPTHS: { key: CategoryDepth; label: string }[] = [
  { key: "division", label: "Division" },
  { key: "group", label: "Group" },
  { key: "class", label: "Class" },
  { key: "leaf", label: "Leaf" },
];

const STACKS: { key: StackBy; label: string }[] = [
  { key: "category", label: "Category" },
  { key: "account", label: "Account" },
  { key: "person", label: "Person" },
];

const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

function oneOf<T extends string>(value: string, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

const DAY_MS = 86_400_000;

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const value = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");

  const today = new Date().toISOString().slice(0, 10);
  const presets = rangePresets(today);

  const requestedGranularity = oneOf(
    value("gran"),
    GRANULARITIES.map((entry) => entry.key),
    "month",
  );
  const depth = oneOf(
    value("depth"),
    DEPTHS.map((entry) => entry.key),
    "class",
  );
  const stack = oneOf(
    value("stack"),
    STACKS.map((entry) => entry.key),
    "category",
  );
  const scope: Scope = value("scope") === "settled" ? "settled" : "all";
  const consumptionOnly = value("consumption") === "1";
  const type = oneOf(value("type"), ["all", "out", "in"] as const, "all");
  const accountId = value("account");
  const person = value("person");
  const category = value("category");
  const q = value("q");

  const presetParam = value("preset");
  let from = isDate(value("from")) ? value("from") : presets[4].from;
  let to = isDate(value("to")) ? value("to") : today;

  if (presetParam === "all") {
    const earliest = earliestTransactionDate();
    if (earliest) from = earliest;
  }
  if (from > to) [from, to] = [to, from];

  const spanDays = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1);
  let granularity = requestedGranularity;
  let granularityNote: string | null = null;
  if (granularity === "day" && spanDays > 370) {
    granularity = "week";
    granularityNote = "Switched to weeks: a daily chart over this range would be unreadable.";
  }
  if (granularity === "week" && spanDays > 2200) {
    granularity = "month";
    granularityNote = "Switched to months: the range spans too many weeks.";
  }

  const { previousFrom } = previousRange(from, to);
  const rows = loadAnalyticsRows({
    from,
    to,
    previousFrom,
    accountId: accountId || undefined,
    person: person || undefined,
    category: category || undefined,
    q: q || undefined,
    type,
  });

  const data = aggregate(rows, {
    from,
    to,
    previousFrom,
    granularity,
    depth,
    stackBy: stack,
    scope,
    consumptionOnly,
  });

  const state = {
    from,
    to,
    gran: requestedGranularity,
    depth,
    stack,
    scope,
    consumption: consumptionOnly ? "1" : "0",
    type,
    account: accountId,
    person,
    category,
    q,
  };

  const analyticsHref = (overrides: Record<string, string | undefined> = {}) => {
    const merged: Record<string, string | undefined> = { ...state, ...overrides };
    const search = new URLSearchParams();
    for (const [key, entry] of Object.entries(merged)) {
      if (entry) search.set(key, entry);
    }
    return `/analytics?${search.toString()}`;
  };

  const txHref = (extra: Record<string, string> = {}, range = { from, to }) => {
    const search = new URLSearchParams({ from: range.from, to: range.to });
    if (accountId) search.set("accountId", accountId);
    if (person) search.set("person", person);
    for (const [key, entry] of Object.entries(extra)) {
      if (entry) search.set(key, entry);
    }
    return `/transactions?${search.toString()}`;
  };

  const accounts = loadAccounts();
  const categoryOptions = loadCategories()
    .filter((row) => row.depth <= 1)
    .map((row) => ({ path: row.path, label: row.depth === 0 ? row.name : row.name }));

  const chartRows: CategoryChartRow[] = data.categories.slice(0, 10).map((slice, index) => ({
    key: slice.key,
    label: slice.label,
    amountCents: slice.amountCents,
    share: slice.share,
    count: slice.count,
    color: slice.uncategorized ? "#e7b168" : SERIES_COLORS[index % SERIES_COLORS.length],
    href: slice.uncategorized
      ? txHref({ status: "uncategorized" })
      : txHref({ category: slice.path ?? "" }),
  }));

  const activePreset = presets.find((preset) => preset.from === from && preset.to === to)?.key ??
    (presetParam === "all" ? "all" : null);

  const delta = (current: number, previous: number, invert = false) => {
    if (!previous) return <span className="text-faint">no prior period</span>;
    const change = (current - previous) / previous;
    const up = change >= 0;
    const good = invert ? !up : up;
    return (
      <span className={good ? "text-accent" : "text-warn"}>
        {up ? "▲" : "▼"} {percent(Math.abs(change))} vs previous
      </span>
    );
  };

  return (
    <>
      <PageHeader
        eyebrow="Analytics"
        title="Where the money actually goes"
        description="Every transaction in the range counts, including the ones nobody has categorised yet. Filters and granularity live in the URL, so any view is linkable."
        actions={
          <ButtonLink href={`/export?from=${from}&to=${to}${accountId ? `&accountId=${accountId}` : ""}`}>
            <Download className="h-4 w-4" />
            Export range
          </ButtonLink>
        }
      />

      <Card className="mb-6">
        <CardBody className="space-y-3 py-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[10px] uppercase tracking-wider text-faint">Range</span>
            <Chip
              href={analyticsHref({ preset: "all", from: "", to: "" })}
              active={activePreset === "all"}
            >
              All time
            </Chip>
            {presets.filter((preset) => preset.key !== "all").map((preset) => (
              <Chip
                key={preset.key}
                href={analyticsHref({ preset: "", from: preset.from, to: preset.to })}
                active={activePreset === preset.key}
              >
                {preset.label}
              </Chip>
            ))}
          </div>

          <form method="get" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="gran" value={requestedGranularity} />
            <input type="hidden" name="depth" value={depth} />
            <input type="hidden" name="stack" value={stack} />
            <input type="hidden" name="scope" value={scope} />
            <input type="hidden" name="consumption" value={consumptionOnly ? "1" : "0"} />
            <input type="hidden" name="type" value={type} />

            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-wider text-faint">From</span>
              <Input type="date" name="from" defaultValue={from} className="h-8 w-[140px] text-[12px]" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-wider text-faint">To</span>
              <Input type="date" name="to" defaultValue={to} className="h-8 w-[140px] text-[12px]" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-wider text-faint">Account</span>
              <Select name="account" defaultValue={accountId} wrapperClassName="w-[190px]">
                <option value="">All accounts</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {accountLabel(account)}
                  </option>
                ))}
              </Select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-wider text-faint">Person</span>
              <Select name="person" defaultValue={person} wrapperClassName="w-[130px]">
                <option value="">Anyone</option>
                {[...new Set(accounts.map((account) => account.person))].map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </Select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-wider text-faint">Category</span>
              <Select name="category" defaultValue={category} wrapperClassName="w-[170px]">
                <option value="">Everything</option>
                {categoryOptions.map((option) => (
                  <option key={option.path} value={option.path}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </label>
            <label className="flex min-w-[160px] flex-1 flex-col gap-1">
              <span className="text-[10px] uppercase tracking-wider text-faint">Search</span>
              <Input name="q" defaultValue={q} placeholder="Description, vendor" className="h-8 text-[12px]" />
            </label>
            <button
              type="submit"
              className="h-8 rounded-lg border border-line bg-panel2 px-3 text-[12px] font-medium text-ink hover:border-line-strong"
            >
              Apply
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Segmented label="Granularity">
              {GRANULARITIES.map((entry) => (
                <Chip key={entry.key} href={analyticsHref({ gran: entry.key })} active={requestedGranularity === entry.key}>
                  {entry.label}
                </Chip>
              ))}
            </Segmented>
            <Segmented label="Category depth">
              {DEPTHS.map((entry) => (
                <Chip key={entry.key} href={analyticsHref({ depth: entry.key })} active={depth === entry.key}>
                  {entry.label}
                </Chip>
              ))}
            </Segmented>
            <Segmented label="Stack by">
              {STACKS.map((entry) => (
                <Chip key={entry.key} href={analyticsHref({ stack: entry.key })} active={stack === entry.key}>
                  {entry.label}
                </Chip>
              ))}
            </Segmented>
            <Segmented label="Rows">
              <Chip href={analyticsHref({ scope: "all" })} active={scope === "all"}>
                Everything
              </Chip>
              <Chip href={analyticsHref({ scope: "settled" })} active={scope === "settled"}>
                Settled only
              </Chip>
            </Segmented>
            <Segmented label="Spend">
              <Chip href={analyticsHref({ consumption: "0" })} active={!consumptionOnly}>
                All outflows
              </Chip>
              <Chip href={analyticsHref({ consumption: "1" })} active={consumptionOnly}>
                Consumption only
              </Chip>
            </Segmented>
            <Segmented label="Type">
              <Chip href={analyticsHref({ type: "all" })} active={type === "all"}>
                Both
              </Chip>
              <Chip href={analyticsHref({ type: "out" })} active={type === "out"}>
                Out
              </Chip>
              <Chip href={analyticsHref({ type: "in" })} active={type === "in"}>
                In
              </Chip>
            </Segmented>
          </div>
        </CardBody>
      </Card>

      {data.totals.count === 0 ? (
        <EmptyState
          title="Nothing in this range"
          description="Widen the dates, clear a filter, or import a statement. Every figure on this page is built from the transactions table, so an empty range stays empty."
          action={<ButtonLink href="/import" variant="primary">Import a statement</ButtonLink>}
        />
      ) : (
        <div className="space-y-6">
          {data.currencies.length > 1 ? (
            <div className="flex items-start gap-2 rounded-lg border border-warn/25 bg-warn-dim/40 px-3 py-2 text-[12px] text-warn">
              <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                This range mixes {data.currencies.join(", ")}. Amounts are summed without conversion and shown as{" "}
                {data.currency}.
              </span>
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <Stat
              label="Spend"
              value={money(data.totals.spendCents, data.currency)}
              hint={delta(data.totals.spendCents, data.previous.spendCents, true)}
            />
            <Stat
              label="Income"
              value={money(data.totals.incomeCents, data.currency)}
              hint={delta(data.totals.incomeCents, data.previous.incomeCents)}
              tone="accent"
            />
            <Stat
              label="Net"
              value={money(data.totals.netCents, data.currency)}
              hint={delta(data.totals.netCents, data.previous.netCents)}
            />
            <Stat
              label="Categorised"
              value={percent(data.totals.coverage)}
              hint={`${money(data.totals.spendCents - data.totals.uncategorizedCents, data.currency)} of ${money(
                data.totals.spendCents,
                data.currency,
              )}`}
            />
            <Stat
              label="Uncategorised"
              value={money(data.totals.uncategorizedCents, data.currency)}
              hint={`${plural(data.totals.uncategorizedCount, "transaction")} waiting`}
              tone={data.totals.uncategorizedCents > 0 ? "warn" : "default"}
            />
            <Stat
              label={consumptionOnly ? "Excluded from spend" : "Transactions"}
              value={
                consumptionOnly
                  ? money(data.totals.excludedCents, data.currency)
                  : String(data.totals.count)
              }
              hint={consumptionOnly ? "Cash, transfers, loans, taxes" : `${percent(data.totals.coverage)} categorised`}
            />
          </div>

          {data.totals.internalTransferCount > 0 ? (
            <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-faint">
              <span>
                {plural(data.totals.internalTransferCount, "leg")} of matched internal transfers excluded from these
                totals ({money(data.totals.internalTransferCents, data.currency)}).
              </span>
              <Link href="/transfers" className="text-accent hover:underline">
                Review transfers
              </Link>
            </p>
          ) : null}

          <Card>
            <CardHeader
              title="Spend over time"
              description={`${granularity === "day" ? "Daily" : granularity === "week" ? "Weekly" : granularity === "month" ? "Monthly" : granularity === "quarter" ? "Quarterly" : "Yearly"} outflows, stacked by ${stack}. The line is income.`}
              actions={<Badge tone="info">{displayDate(from)} → {displayDate(to)}</Badge>}
            />
            <CardBody className="space-y-2">
              {granularityNote ? <p className="text-[11px] text-warn">{granularityNote}</p> : null}
              <div className="flex flex-wrap gap-2">
                {data.series.map((entry) => (
                  <span key={entry.key} className="inline-flex items-center gap-1.5 text-[11px] text-muted">
                    <span className="h-2 w-2 rounded-sm" style={{ background: entry.color }} />
                    {entry.label}
                  </span>
                ))}
                <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
                  <span className="h-px w-4 border-t border-dashed border-ink/60" />
                  Income (right axis)
                </span>
              </div>
              <SpendChart
                buckets={data.buckets}
                series={data.series}
                currency={data.currency}
                bucketHrefs={data.buckets.map((bucket) => txHref({}, { from: bucket.start, to: bucket.end }))}
              />
              <p className="text-[11px] text-faint">
                {granularity === "day" ? "Each bar is one day." : `Each bar is one ${granularity}.`} Click a bar to
                open that period in Transactions; the line follows the right axis.
              </p>
            </CardBody>
          </Card>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <Card>
              <CardHeader
                title="Categories"
                description={`Spend rolled up to the ${depth} level.`}
                actions={<Badge>{data.categories.length} nodes</Badge>}
              />
              <CardBody className="space-y-4">
                <CategoryChart rows={chartRows} currency={data.currency} />
                <ul className="divide-y divide-line border-t border-line">
                  {data.categories.slice(0, 12).map((slice) => (
                    <li key={slice.key}>
                      <Link
                        href={
                          slice.uncategorized
                            ? txHref({ status: "uncategorized" })
                            : txHref({ category: slice.path ?? "" })
                        }
                        className="group flex items-center gap-3 py-2"
                      >
                        <span className="min-w-0 flex-1">
                          <span
                            className={cn(
                              "block truncate text-[12.5px]",
                              slice.uncategorized ? "text-warn" : "text-ink",
                            )}
                          >
                            {slice.label}
                          </span>
                          <span className="block truncate text-[10px] text-faint">
                            {slice.path ?? "No category yet"} · {plural(slice.count, "row")}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block text-[12px] text-ink tnum">
                            {money(slice.amountCents, data.currency)}
                          </span>
                          <span className="block text-[10px] text-faint tnum">{percent(slice.share)}</span>
                        </span>
                        <ArrowUpRight className="h-3 w-3 shrink-0 text-faint opacity-0 group-hover:opacity-100" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>

            <div className="space-y-6">
              <Card className={data.totals.uncategorizedCents > 0 ? "border-warn/30" : undefined}>
                <CardHeader
                  title="Uncategorised"
                  description="Included in every total on this page, so the gap is visible rather than absorbed."
                  actions={
                    <Badge tone={data.totals.uncategorizedCents > 0 ? "warn" : "accent"}>
                      {plural(data.totals.uncategorizedCount, "row")}
                    </Badge>
                  }
                />
                <CardBody className="space-y-3">
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-semibold text-warn tnum">
                      {money(data.totals.uncategorizedCents, data.currency)}
                    </span>
                    <span className="text-[11px] text-faint">
                      {percent(
                        data.totals.spendCents > 0
                          ? data.totals.uncategorizedCents / data.totals.spendCents
                          : null,
                      )}{" "}
                      of spend
                    </span>
                  </div>

                  {data.uncategorizedMerchants.length > 0 ? (
                    <ul className="space-y-1.5">
                      {data.uncategorizedMerchants.slice(0, 5).map((merchant) => (
                        <li key={merchant.vendor} className="flex items-center justify-between gap-3 text-[12px]">
                          <span className="min-w-0 truncate text-muted">{merchant.vendor}</span>
                          <span className="shrink-0 text-faint tnum">
                            {merchant.count} · {money(merchant.totalCents, data.currency)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[12px] text-muted">Everything in this range has a category.</p>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <ButtonLink href="/review" size="sm" variant="primary">
                      <Sparkles className="h-3.5 w-3.5" />
                      Review
                    </ButtonLink>
                    <ButtonLink href={txHref({ status: "uncategorized" })} size="sm">
                      See the rows
                    </ButtonLink>
                  </div>

                  {data.totals.uncategorizedIncomeCents > 0 ? (
                    <p className="text-[11px] text-faint">
                      Plus {money(data.totals.uncategorizedIncomeCents, data.currency)} of uncategorised income.
                    </p>
                  ) : null}
                </CardBody>
              </Card>

              <Card>
                <CardHeader title="Accounts" description="Spend, income and the share still open." />
                <CardBody className="space-y-2">
                  {data.accounts.map((account) => (
                    <Link
                      key={account.accountId}
                      href={txHref({}, { from, to }) + `&accountId=${account.accountId}`}
                      className="block rounded-lg border border-line bg-panel2/40 px-3 py-2 transition-colors hover:border-line-strong"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[12px] text-ink">{account.label}</span>
                        <span className="shrink-0 text-[12px] text-ink tnum">
                          {money(account.spendCents, data.currency)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between text-[10px] text-faint">
                        <span>
                          +{money(account.incomeCents, data.currency)} in · {plural(account.count, "row")}
                        </span>
                        <span className={account.uncategorizedCents > 0 ? "text-warn" : undefined}>
                          {account.uncategorizedCents > 0
                            ? `${money(account.uncategorizedCents, data.currency)} open`
                            : "settled"}
                        </span>
                      </div>
                    </Link>
                  ))}
                </CardBody>
              </Card>
            </div>
          </div>

          <Card>
            <CardHeader
              title="Merchants"
              description="Biggest outflows first. Each row opens the matching transactions."
              actions={<Badge>{data.merchants.length} vendors</Badge>}
            />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-[12px]">
                <thead className="border-b border-line bg-panel2/50 text-[10px] uppercase tracking-wider text-faint">
                  <tr>
                    <th className="px-5 py-2 font-medium">Vendor</th>
                    <th className="px-3 py-2 text-right font-medium">Rows</th>
                    <th className="px-3 py-2 text-right font-medium">Total</th>
                    <th className="px-3 py-2 text-right font-medium">Average</th>
                    <th className="px-3 py-2 text-right font-medium">Share</th>
                    <th className="px-3 py-2 text-right font-medium">Last seen</th>
                    <th className="px-5 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.merchants.slice(0, 15).map((merchant) => (
                    <tr key={merchant.vendor} className="group hover:bg-panel2/40">
                      <td className="max-w-[280px] px-5 py-2">
                        <Link
                          href={txHref({ vendor: merchant.vendor })}
                          className="block truncate text-ink hover:text-accent"
                        >
                          {merchant.vendor}
                        </Link>
                        {merchant.uncategorizedCount > 0 ? (
                          <span className="text-[10px] text-warn">
                            {merchant.uncategorizedCount} uncategorised
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 text-right text-muted tnum">{merchant.count}</td>
                      <td className="px-3 py-2 text-right text-ink tnum">
                        {money(merchant.totalCents, data.currency)}
                      </td>
                      <td className="px-3 py-2 text-right text-muted tnum">
                        {money(merchant.averageCents, data.currency)}
                      </td>
                      <td className="px-3 py-2 text-right text-muted tnum">{percent(merchant.share)}</td>
                      <td className="px-3 py-2 text-right text-faint tnum">{displayDate(merchant.lastSeen)}</td>
                      <td className="px-5 py-2 text-right">
                        <ArrowUpRight className="ml-auto h-3 w-3 text-faint opacity-0 group-hover:opacity-100" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </>
  );
}

function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex h-6 items-center rounded-md border px-2 text-[11px] transition-colors",
        active
          ? "border-accent/40 bg-accent-dim text-accent"
          : "border-line bg-panel2/60 text-muted hover:border-line-strong hover:text-ink",
      )}
    >
      {children}
    </Link>
  );
}

function Segmented({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[10px] uppercase tracking-wider text-faint">{label}</span>
      <div className="flex items-center gap-1">{children}</div>
    </div>
  );
}
