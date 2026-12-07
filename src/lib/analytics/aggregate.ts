export type Granularity = "day" | "week" | "month" | "quarter" | "year";
export type CategoryDepth = "division" | "group" | "class" | "leaf";
export type StackBy = "category" | "account" | "person";
export type Scope = "all" | "settled";

export type AnalyticsRow = {
  id: string;
  postedAt: string;
  amountCents: number;
  currency: string;
  categoryPath: string | null;
  status: string;
  vendor: string | null;
  counterparty: string | null;
  transferId: string | null;
  accountId: string;
  accountLabel: string;
  org: string;
  person: string;
};

export type AggregateOptions = {
  from: string;
  to: string;
  previousFrom: string;
  granularity: Granularity;
  depth: CategoryDepth;
  stackBy: StackBy;
  scope: Scope;
  consumptionOnly: boolean;
  seriesLimit?: number;
};

export type Bucket = {
  key: string;
  label: string;
  start: string;
  end: string;
  spendCents: number;
  incomeCents: number;
  netCents: number;
  uncategorizedCents: number;
  uncategorizedCount: number;
  series: Record<string, number>;
};

export type SeriesKey = { key: string; label: string; color: string };

export type CategorySlice = {
  key: string;
  label: string;
  path: string | null;
  amountCents: number;
  count: number;
  share: number;
  uncategorized: boolean;
};

export type AccountSlice = {
  accountId: string;
  label: string;
  org: string;
  person: string;
  spendCents: number;
  incomeCents: number;
  netCents: number;
  uncategorizedCents: number;
  count: number;
};

export type MerchantSlice = {
  vendor: string;
  count: number;
  totalCents: number;
  averageCents: number;
  share: number;
  lastSeen: string;
  uncategorizedCount: number;
};

export type UncategorizedMerchant = {
  vendor: string;
  count: number;
  totalCents: number;
};

export type Analytics = {
  totals: {
    spendCents: number;
    incomeCents: number;
    netCents: number;
    count: number;
    uncategorizedCents: number;
    uncategorizedIncomeCents: number;
    uncategorizedCount: number;
    excludedCents: number;
    internalTransferCents: number;
    internalTransferCount: number;
    coverage: number | null;
  };
  previous: {
    spendCents: number;
    incomeCents: number;
    netCents: number;
    count: number;
  };
  buckets: Bucket[];
  series: SeriesKey[];
  categories: CategorySlice[];
  accounts: AccountSlice[];
  merchants: MerchantSlice[];
  uncategorizedMerchants: UncategorizedMerchant[];
  currencies: string[];
  currency: string;
};

export const SERIES_COLORS = [
  "#6fe3a1",
  "#86b8f5",
  "#e7b168",
  "#ef7c7c",
  "#b39dfa",
  "#5fd0c5",
  "#f29e6b",
  "#9aa4b2",
];

export const UNCATEGORIZED_KEY = "__uncategorized";
export const OTHER_KEY = "__other";
const UNCATEGORIZED_COLOR = "#e7b168";
const OTHER_COLOR = "#5a5e69";

const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function parseIso(iso: string): Date {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(year, (month ?? 1) - 1, day ?? 1));
}

export function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

function startOfWeek(date: Date): Date {
  const day = date.getUTCDay() || 7;
  return addDays(date, 1 - day);
}

function startOfMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

function startOfQuarter(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), Math.floor(date.getUTCMonth() / 3) * 3, 1));
}

function startOfYear(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
}

export function bucketStart(iso: string, granularity: Granularity): Date {
  const date = parseIso(iso);
  switch (granularity) {
    case "day":
      return date;
    case "week":
      return startOfWeek(date);
    case "month":
      return startOfMonth(date);
    case "quarter":
      return startOfQuarter(date);
    case "year":
      return startOfYear(date);
  }
}

export function nextBucket(date: Date, granularity: Granularity): Date {
  switch (granularity) {
    case "day":
      return addDays(date, 1);
    case "week":
      return addDays(date, 7);
    case "month":
      return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
    case "quarter":
      return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 3, 1));
    case "year":
      return new Date(Date.UTC(date.getUTCFullYear() + 1, 0, 1));
  }
}

/** ISO 8601 week number, Monday-based. */
export function isoWeek(date: Date): { year: number; week: number } {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((target.getTime() - yearStart.getTime()) / DAY_MS + 1) / 7);
  return { year: target.getUTCFullYear(), week };
}

export function bucketKey(iso: string, granularity: Granularity): string {
  const start = bucketStart(iso, granularity);
  switch (granularity) {
    case "day":
      return toIso(start);
    case "week": {
      const { year, week } = isoWeek(start);
      return `${year}-W${String(week).padStart(2, "0")}`;
    }
    case "month":
      return toIso(start).slice(0, 7);
    case "quarter":
      return `${start.getUTCFullYear()}-Q${Math.floor(start.getUTCMonth() / 3) + 1}`;
    case "year":
      return String(start.getUTCFullYear());
  }
}

export function bucketLabel(key: string, granularity: Granularity): string {
  if (granularity === "day") {
    const date = parseIso(key);
    return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
  }
  if (granularity === "week") {
    const [, week] = key.split("-W");
    return `W${week}`;
  }
  if (granularity === "month") {
    const [year, month] = key.split("-").map(Number);
    return `${MONTHS[month - 1]} ${String(year).slice(2)}`;
  }
  if (granularity === "quarter") {
    const [year, quarter] = key.split("-");
    return `${quarter} ${year.slice(2)}`;
  }
  return key;
}

export function enumerateBuckets(
  from: string,
  to: string,
  granularity: Granularity,
): { key: string; label: string; start: string; end: string }[] {
  const end = parseIso(to);
  const out: { key: string; label: string; start: string; end: string }[] = [];
  let cursor = bucketStart(from, granularity);
  let guard = 0;

  while (cursor <= end && guard < 5000) {
    const next = nextBucket(cursor, granularity);
    const key = bucketKey(toIso(cursor), granularity);
    out.push({
      key,
      label: bucketLabel(key, granularity),
      start: toIso(cursor),
      end: toIso(addDays(next, -1)),
    });
    cursor = next;
    guard += 1;
  }
  return out;
}

const DEPTH_INDEX: Record<CategoryDepth, number> = {
  division: 1,
  group: 2,
  class: 3,
  leaf: 4,
};

export function categoryKey(path: string, depth: CategoryDepth): string {
  const parts = path.split(":");
  const index = DEPTH_INDEX[depth];
  if (parts.length <= index) return path;
  return parts.slice(0, index + 1).join(":");
}

function categoryLabel(key: string): string {
  return key.split(":").slice(-1)[0];
}

export function isExcludedCategory(path: string | null): boolean {
  if (!path) return false;
  return path.startsWith("Expenses:Excluded") || path.startsWith("Expenses:Non-Consumption");
}

function emptyBucket(meta: { key: string; label: string; start: string; end: string }): Bucket {
  return {
    ...meta,
    spendCents: 0,
    incomeCents: 0,
    netCents: 0,
    uncategorizedCents: 0,
    uncategorizedCount: 0,
    series: {},
  };
}

export function aggregate(rows: AnalyticsRow[], options: AggregateOptions): Analytics {
  const limit = options.seriesLimit ?? 6;
  const inRange = rows.filter((row) => row.postedAt >= options.from && row.postedAt <= options.to);
  const previousRows = rows.filter(
    (row) => row.postedAt >= options.previousFrom && row.postedAt < options.from,
  );

  const inScope = (row: AnalyticsRow) => (options.scope === "settled" ? row.status === "approved" : true);

  // Matched internal transfers are the same money twice: never spend, never income.
  const scopedCurrent = inRange.filter(inScope);
  const scopedPrevious = previousRows.filter(inScope);
  const current = scopedCurrent.filter((row) => !row.transferId);
  const previous = scopedPrevious.filter((row) => !row.transferId);
  const transferLegs = scopedCurrent.filter((row) => row.transferId);
  const internalTransferCents = transferLegs
    .filter((row) => row.amountCents < 0)
    .reduce((total, row) => total - row.amountCents, 0);

  const spendRows = options.consumptionOnly
    ? current.filter((row) => !isExcludedCategory(row.categoryPath))
    : current;

  const excludedCents = current
    .filter((row) => isExcludedCategory(row.categoryPath) && row.amountCents < 0)
    .reduce((total, row) => total + -row.amountCents, 0);

  const buckets = enumerateBuckets(options.from, options.to, options.granularity).map(emptyBucket);
  const bucketByKey = new Map(buckets.map((bucket) => [bucket.key, bucket]));

  let spendCents = 0;
  let incomeCents = 0;
  let uncategorizedCents = 0;
  let uncategorizedIncomeCents = 0;
  let uncategorizedCount = 0;

  const spendBySeries = new Map<string, number>();
  const categoryTotals = new Map<string, { amountCents: number; count: number; path: string | null }>();
  const accountTotals = new Map<string, AccountSlice>();
  const merchantTotals = new Map<string, MerchantSlice>();
  const openMerchantTotals = new Map<string, UncategorizedMerchant>();

  const seriesKeyFor = (row: AnalyticsRow): string => {
    if (options.stackBy === "account") return row.accountId;
    if (options.stackBy === "person") return row.person;
    if (!row.categoryPath) return UNCATEGORIZED_KEY;
    return categoryKey(row.categoryPath, options.depth);
  };

  for (const row of spendRows) {
    const isSpend = row.amountCents < 0;
    const magnitude = isSpend ? -row.amountCents : row.amountCents;
    if (!row.categoryPath) {
      uncategorizedCount += 1;
      if (isSpend) uncategorizedCents += magnitude;
      else uncategorizedIncomeCents += magnitude;
    }

    const bucket = bucketByKey.get(bucketKey(row.postedAt, options.granularity));
    if (bucket) {
      if (isSpend) {
        bucket.spendCents += magnitude;
        const key = seriesKeyFor(row);
        bucket.series[key] = (bucket.series[key] ?? 0) + magnitude;
        spendBySeries.set(key, (spendBySeries.get(key) ?? 0) + magnitude);
      } else {
        bucket.incomeCents += magnitude;
        incomeCents += magnitude;
      }
      if (!row.categoryPath) {
        bucket.uncategorizedCount += 1;
        if (isSpend) bucket.uncategorizedCents += magnitude;
      }
    }

    if (isSpend) {
      spendCents += magnitude;
      const key = row.categoryPath
        ? categoryKey(row.categoryPath, options.depth)
        : UNCATEGORIZED_KEY;
      const entry = categoryTotals.get(key) ?? {
        amountCents: 0,
        count: 0,
        path: row.categoryPath ? key : null,
      };
      entry.amountCents += magnitude;
      entry.count += 1;
      categoryTotals.set(key, entry);

      const vendor = row.vendor || row.counterparty || "Unknown";
      const merchant = merchantTotals.get(vendor) ?? {
        vendor,
        count: 0,
        totalCents: 0,
        averageCents: 0,
        share: 0,
        lastSeen: row.postedAt,
        uncategorizedCount: 0,
      };
      merchant.count += 1;
      merchant.totalCents += magnitude;
      merchant.lastSeen = row.postedAt > merchant.lastSeen ? row.postedAt : merchant.lastSeen;
      if (!row.categoryPath) merchant.uncategorizedCount += 1;
      merchantTotals.set(vendor, merchant);

      if (!row.categoryPath) {
        const open = openMerchantTotals.get(vendor) ?? { vendor, count: 0, totalCents: 0 };
        open.count += 1;
        open.totalCents += magnitude;
        openMerchantTotals.set(vendor, open);
      }
    }

    const account = accountTotals.get(row.accountId) ?? {
      accountId: row.accountId,
      label: row.accountLabel,
      org: row.org,
      person: row.person,
      spendCents: 0,
      incomeCents: 0,
      netCents: 0,
      uncategorizedCents: 0,
      count: 0,
    };
    account.count += 1;
    if (isSpend) {
      account.spendCents += magnitude;
      if (!row.categoryPath) account.uncategorizedCents += magnitude;
    } else {
      account.incomeCents += magnitude;
    }
    account.netCents = account.incomeCents - account.spendCents;
    accountTotals.set(row.accountId, account);
  }

  // Top series plus an Other bucket; uncategorised is always kept separate.
  const ranked = [...spendBySeries.entries()]
    .filter(([key]) => key !== UNCATEGORIZED_KEY)
    .sort((a, b) => b[1] - a[1]);
  const top = ranked.slice(0, limit);
  const rest = ranked.slice(limit);
  const topKeys = new Set(top.map(([key]) => key));

  const labelFor = (key: string): string => {
    if (key === UNCATEGORIZED_KEY) return "Uncategorised";
    if (key === OTHER_KEY) return "Other";
    if (options.stackBy === "account") {
      return accountTotals.get(key)?.label ?? key;
    }
    if (options.stackBy === "person") return key;
    return categoryLabel(key);
  };

  const palette = SERIES_COLORS;
  const series: SeriesKey[] = top.map(([key], index) => ({
    key,
    label: labelFor(key),
    color: palette[index % palette.length],
  }));
  if (rest.length > 0) {
    series.push({ key: OTHER_KEY, label: "Other", color: OTHER_COLOR });
  }
  if ((spendBySeries.get(UNCATEGORIZED_KEY) ?? 0) > 0) {
    series.push({ key: UNCATEGORIZED_KEY, label: "Uncategorised", color: UNCATEGORIZED_COLOR });
  }

  for (const bucket of buckets) {
    const normalised: Record<string, number> = {};
    let other = 0;
    for (const [key, value] of Object.entries(bucket.series)) {
      if (topKeys.has(key)) normalised[key] = value;
      else if (key === UNCATEGORIZED_KEY) normalised[UNCATEGORIZED_KEY] = value;
      else other += value;
    }
    if (rest.length > 0 && other > 0) normalised[OTHER_KEY] = other;
    bucket.series = normalised;
    bucket.netCents = bucket.incomeCents - bucket.spendCents;
  }

  const categories: CategorySlice[] = [...categoryTotals.entries()]
    .map(([key, value]) => ({
      key,
      label: key === UNCATEGORIZED_KEY ? "Uncategorised" : categoryLabel(key),
      path: value.path,
      amountCents: value.amountCents,
      count: value.count,
      share: spendCents > 0 ? value.amountCents / spendCents : 0,
      uncategorized: key === UNCATEGORIZED_KEY,
    }))
    .sort((a, b) => {
      if (a.uncategorized !== b.uncategorized) return a.uncategorized ? -1 : 1;
      return b.amountCents - a.amountCents;
    });

  const accounts = [...accountTotals.values()].sort((a, b) => b.spendCents - a.spendCents);
  const uncategorizedMerchants = [...openMerchantTotals.values()]
    .sort((a, b) => b.totalCents - a.totalCents)
    .slice(0, 6);
  const merchants = [...merchantTotals.values()]
    .map((merchant) => ({
      ...merchant,
      averageCents: merchant.count > 0 ? Math.round(merchant.totalCents / merchant.count) : 0,
      share: spendCents > 0 ? merchant.totalCents / spendCents : 0,
    }))
    .sort((a, b) => b.totalCents - a.totalCents);

  let previousSpend = 0;
  let previousIncome = 0;
  for (const row of previous) {
    if (row.amountCents < 0) previousSpend += -row.amountCents;
    else previousIncome += row.amountCents;
  }

  const currencies = [...new Set(current.map((row) => row.currency))];
  const currencyCounts = new Map<string, number>();
  for (const row of current) currencyCounts.set(row.currency, (currencyCounts.get(row.currency) ?? 0) + 1);
  const currency = [...currencyCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "EUR";

  const categorisedSpend = spendCents - uncategorizedCents;

  return {
    totals: {
      spendCents,
      incomeCents,
      netCents: incomeCents - spendCents,
      count: current.length,
      uncategorizedCents,
      uncategorizedIncomeCents,
      uncategorizedCount,
      excludedCents,
      internalTransferCents,
      internalTransferCount: transferLegs.length,
      coverage: spendCents > 0 ? categorisedSpend / spendCents : null,
    },
    previous: {
      spendCents: previousSpend,
      incomeCents: previousIncome,
      netCents: previousIncome - previousSpend,
      count: previous.length,
    },
    buckets,
    series,
    categories,
    accounts,
    merchants,
    uncategorizedMerchants,
    currencies,
    currency,
  };
}

/** Same-length window immediately before `from`. */
export function previousRange(from: string, to: string): { previousFrom: string; previousTo: string } {
  const start = parseIso(from);
  const end = parseIso(to);
  const length = Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1;
  const previousFrom = addDays(start, -length);
  return { previousFrom: toIso(previousFrom), previousTo: toIso(addDays(start, -1)) };
}

export function rangePresets(today: string): { key: string; label: string; from: string; to: string }[] {
  const date = parseIso(today);
  const monthStart = startOfMonth(date);
  const yearStart = startOfYear(date);
  return [
    {
      key: "this-month",
      label: "This month",
      from: toIso(monthStart),
      to: today,
    },
    {
      key: "last-month",
      label: "Last month",
      from: toIso(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1))),
      to: toIso(addDays(monthStart, -1)),
    },
    {
      key: "last-3",
      label: "Last 3 months",
      from: toIso(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 2, 1))),
      to: today,
    },
    {
      key: "ytd",
      label: "Year to date",
      from: toIso(yearStart),
      to: today,
    },
    {
      key: "last-12",
      label: "Last 12 months",
      from: toIso(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 11, 1))),
      to: today,
    },
    {
      key: "all",
      label: "All time",
      from: "1970-01-01",
      to: today,
    },
  ];
}
