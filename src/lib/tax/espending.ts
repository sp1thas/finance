import type { GreekESpendingParams } from "./gr-espending-params";

/**
 * Greek 30% electronic-spending estimate. Pure: the server layer loads rows and
 * owner choices, this decides what counts and does the maths in integer cents.
 * An estimate, not tax advice.
 */

export type ESpendingRow = {
  id: string;
  postedAt: string;
  amountCents: number;
  currency: string;
  categoryPath: string | null;
  status: string;
  transferId: string | null;
  person: string;
  accountType: string;
  description: string;
};

export type Overrides = {
  /** Transaction ids the owner chose to leave out. */
  excluded: string[];
  /** Transaction ids the owner chose to count although the heuristic left them out. */
  included: string[];
};

export type Reason =
  | "counted"
  | "health-double"
  | "owner-included"
  | "owner-excluded"
  | "ledger-excluded"
  | "uncategorised"
  | "not-spending"
  | "cash-tax-loan"
  | "excluded-by-law"
  | "uncertain-category"
  | "foreign-currency";

export type ClassifiedRow = ESpendingRow & {
  reason: Reason;
  counted: boolean;
  /** 2 for qualifying health services in a doubling year, else 1. */
  multiplier: 1 | 2;
  /** What the row adds to the electronic total: spend positive, a refund negative, 0 when not counted. */
  contributionCents: number;
};

function inSubtree(path: string, roots: string[]): boolean {
  return roots.some((root) => path === root || path.startsWith(`${root}:`));
}

export function isHealthDouble(path: string | null, params: GreekESpendingParams): boolean {
  return Boolean(path) && params.healthDoubleCount && inSubtree(path!, params.healthDoubleCategories);
}

/**
 * Every row on an imported bank or card statement moved through a card, a
 * transfer or a direct debit, so it is electronic, except cash withdrawals,
 * which the taxonomy files under Expenses:Excluded. Internal transfers are
 * dropped before this and never reach the list.
 */
function heuristicReason(row: ESpendingRow, params: GreekESpendingParams): Reason {
  if (row.status === "excluded") return "ledger-excluded";
  const path = row.categoryPath;
  if (!path) return "uncategorised";
  if (!path.startsWith("Expenses:")) return "not-spending";
  if (path.startsWith("Expenses:Excluded") || path.startsWith("Expenses:Non-Consumption")) return "cash-tax-loan";
  if (inSubtree(path, params.excludedByLawCategories)) return "excluded-by-law";
  if (inSubtree(path, params.uncertainCategories)) return "uncertain-category";
  if (row.currency !== "EUR") return "foreign-currency";
  return isHealthDouble(path, params) ? "health-double" : "counted";
}

/** Rows that matter to the tracker: outflows, plus refunds into spending categories. Transfers never. */
export function isRelevant(row: ESpendingRow): boolean {
  if (row.transferId) return false;
  if (row.amountCents < 0) return true;
  const path = row.categoryPath ?? "";
  return (
    row.amountCents > 0 &&
    path.startsWith("Expenses:") &&
    !path.startsWith("Expenses:Excluded") &&
    !path.startsWith("Expenses:Non-Consumption")
  );
}

export function classify(row: ESpendingRow, params: GreekESpendingParams, overrides: Overrides): ClassifiedRow {
  const heuristic = heuristicReason(row, params);
  let reason: Reason = heuristic;
  if (overrides.excluded.includes(row.id)) reason = "owner-excluded";
  else if (overrides.included.includes(row.id) && heuristic !== "counted" && heuristic !== "health-double") {
    reason = "owner-included";
  }
  const counted = reason === "counted" || reason === "health-double" || reason === "owner-included";
  const multiplier: 1 | 2 = counted && isHealthDouble(row.categoryPath, params) ? 2 : 1;
  return {
    ...row,
    reason,
    counted,
    multiplier,
    contributionCents: counted ? -row.amountCents * multiplier : 0,
  };
}

export type PersonInput = {
  person: string;
  /** Annual real (taxable) income in cents, or null when the owner has not entered it. */
  incomeCents: number | null;
  exempt: boolean;
};

export type PersonResult = {
  person: string;
  incomeCents: number | null;
  exempt: boolean;
  requiredCents: number | null;
  /** Electronic total toward the requirement, with health services already doubled. */
  countedCents: number;
  /** Plain electronic spend before doubling. */
  plainCents: number;
  /** Health services paid electronically (before doubling). */
  healthCents: number;
  /** What doubling added on top of plainCents. */
  healthBonusCents: number;
  shortfallCents: number | null;
  surplusCents: number | null;
  surchargeCents: number | null;
  notCounted: { reason: Reason; count: number; cents: number }[];
  rows: ClassifiedRow[];
};

/** 30% of income, never more than the cap on required spending. */
export function requiredSpending(incomeCents: number, params: GreekESpendingParams): number {
  if (incomeCents <= 0) return 0;
  return Math.min(Math.round((incomeCents * params.requiredRateBps) / 10_000), params.requiredCapCents);
}

export function surcharge(shortfallCents: number, params: GreekESpendingParams): number {
  return Math.round((Math.max(0, shortfallCents) * params.surchargeBps) / 10_000);
}

export function personResult(
  input: PersonInput,
  rows: ESpendingRow[],
  params: GreekESpendingParams,
  overrides: Overrides,
): PersonResult {
  const classified = rows
    .filter((row) => row.person === input.person && isRelevant(row))
    .map((row) => classify(row, params, overrides))
    .sort((a, b) => (a.postedAt < b.postedAt ? 1 : a.postedAt > b.postedAt ? -1 : a.id.localeCompare(b.id)));

  let countedCents = 0;
  let plainCents = 0;
  let healthCents = 0;
  const skipped = new Map<Reason, { count: number; cents: number }>();
  for (const row of classified) {
    if (row.counted) {
      countedCents += row.contributionCents;
      plainCents += -row.amountCents;
      if (row.multiplier === 2) healthCents += -row.amountCents;
    } else {
      const entry = skipped.get(row.reason) ?? { count: 0, cents: 0 };
      entry.count += 1;
      entry.cents += -row.amountCents;
      skipped.set(row.reason, entry);
    }
  }
  // Refunds may exceed purchases in a sparse ledger; the total cannot go below zero.
  countedCents = Math.max(0, countedCents);
  plainCents = Math.max(0, plainCents);
  healthCents = Math.max(0, healthCents);

  const requiredCents = input.exempt ? 0 : input.incomeCents === null ? null : requiredSpending(input.incomeCents, params);
  const shortfallCents = requiredCents === null ? null : Math.max(0, requiredCents - countedCents);
  const surplusCents = requiredCents === null ? null : Math.max(0, countedCents - requiredCents);

  return {
    person: input.person,
    incomeCents: input.incomeCents,
    exempt: input.exempt,
    requiredCents,
    countedCents,
    plainCents,
    healthCents,
    healthBonusCents: Math.max(0, countedCents - plainCents),
    shortfallCents,
    surplusCents,
    surchargeCents: shortfallCents === null ? null : surcharge(shortfallCents, params),
    notCounted: [...skipped.entries()]
      .map(([reason, value]) => ({ reason, ...value }))
      .sort((a, b) => b.cents - a.cents),
    rows: classified,
  };
}

/**
 * Spouses filing jointly: each has their own requirement, but one spouse's
 * surplus (an exempt spouse's whole spending) may cover the other's shortfall.
 * Returns null while any requirement is unknown.
 */
export function jointShortfall(results: PersonResult[]): number | null {
  if (results.some((result) => result.shortfallCents === null)) return null;
  const shortfall = results.reduce((total, result) => total + (result.shortfallCents ?? 0), 0);
  const surplus = results.reduce((total, result) => total + (result.surplusCents ?? 0), 0);
  return Math.max(0, shortfall - surplus);
}

const DAY_MS = 86_400_000;

export type TimeLeft = { daysLeft: number; weeksLeft: number; closed: boolean };

/**
 * Time left in a calendar tax year, counting today. Whole weeks round down, so
 * "2 weeks left" never overstates the time; the last days show as days.
 */
export function timeLeft(year: number, today: string): TimeLeft {
  const end = Date.UTC(year, 11, 31);
  const start = Date.UTC(year, 0, 1);
  const [y, m, d] = today.slice(0, 10).split("-").map(Number);
  const now = Date.UTC(y, m - 1, d);
  if (now > end) return { daysLeft: 0, weeksLeft: 0, closed: true };
  const from = Math.max(now, start);
  const daysLeft = Math.round((end - from) / DAY_MS) + 1;
  return { daysLeft, weeksLeft: Math.floor(daysLeft / 7), closed: false };
}

/** Spend per remaining week needed to close the gap, rounded up to the cent. */
export function perWeekNeeded(shortfallCents: number, time: TimeLeft): number | null {
  if (time.closed || shortfallCents <= 0) return null;
  const weeks = Math.max(1, time.daysLeft / 7);
  return Math.ceil(shortfallCents / weeks);
}
