/**
 * Internal transfer matching.
 *
 * Two legs of one movement: an outflow from account A and an inflow to account
 * B, for the same amount, within a few days. The household moves money between
 * its own accounts constantly, and counting both legs as spend and income
 * inflates every total on the analytics page.
 */

export type TransferRow = {
  id: string;
  accountId: string;
  accountLabel: string;
  postedAt: string;
  amountCents: number;
  currency: string;
  description: string;
  vendor: string | null;
  status: string;
  transferId: string | null;
};

export type TransferSuggestion = {
  debit: TransferRow;
  credit: TransferRow;
  score: number;
  reasons: string[];
};

export type MatchOptions = {
  /** Maximum days between the two legs. */
  windowDays?: number;
  /** Minimum score to propose a pair. */
  minScore?: number;
  /** Pairs the owner already dismissed, as `${debitId}|${creditId}`. */
  dismissed?: Set<string>;
  /** Cap on returned suggestions. */
  limit?: number;
};

const TRANSFER_HINTS = [
  "μεταφορ",
  "transfer",
  "iris",
  "sepa",
  "διας",
  "εμβασμα",
  "καταθεση",
  "εξοδος",
  "top up",
  "topup",
  "top-up",
  "wallet",
  "revolut",
  "e-banking",
  "ebanking",
  "web banking",
];

const DAY_MS = 86_400_000;

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function dayDiff(a: string, b: string): number {
  const start = Date.parse(`${a.slice(0, 10)}T00:00:00Z`);
  const end = Date.parse(`${b.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return Number.POSITIVE_INFINITY;
  return Math.round(Math.abs(end - start) / DAY_MS);
}

function scorePair(debit: TransferRow, credit: TransferRow, reasons: string[]): number {
  let score = 30;

  if (-debit.amountCents === credit.amountCents) {
    score += 20;
    reasons.push("same amount");
  }

  const days = dayDiff(debit.postedAt, credit.postedAt);
  if (days === 0) {
    score += 15;
    reasons.push("same day");
  } else if (days === 1) {
    score += 10;
    reasons.push("one day apart");
  } else if (days <= 3) {
    score += 5;
    reasons.push(`${days} days apart`);
  }

  const debitHint = TRANSFER_HINTS.some((hint) => fold(debit.description).includes(hint));
  const creditHint = TRANSFER_HINTS.some((hint) => fold(credit.description).includes(hint));
  if (debitHint) {
    score += 10;
    reasons.push("outflow reads as a transfer");
  }
  if (creditHint) {
    score += 10;
    reasons.push("inflow reads as a transfer");
  }
  if (!debitHint && !creditHint) {
    reasons.push("no transfer wording, matched on amount and date");
  }

  return Math.min(score, 100);
}

/**
 * Suggests one-to-one pairs. Greedy by score, so a leg can never be claimed
 * twice; ties break towards the earliest pair.
 */
export function suggestTransfers(
  rows: TransferRow[],
  options: MatchOptions = {},
): TransferSuggestion[] {
  const windowDays = options.windowDays ?? 3;
  const minScore = options.minScore ?? 50;
  const dismissed = options.dismissed ?? new Set<string>();
  const limit = options.limit ?? 200;

  const creditsByAmount = new Map<string, TransferRow[]>();
  for (const row of rows) {
    if (row.amountCents <= 0 || row.transferId) continue;
    const key = `${row.currency}|${row.amountCents}`;
    const bucket = creditsByAmount.get(key) ?? [];
    bucket.push(row);
    creditsByAmount.set(key, bucket);
  }

  const candidates: TransferSuggestion[] = [];
  for (const debit of rows) {
    if (debit.amountCents >= 0 || debit.transferId) continue;
    const bucket = creditsByAmount.get(`${debit.currency}|${-debit.amountCents}`);
    if (!bucket) continue;

    for (const credit of bucket) {
      if (credit.accountId === debit.accountId) continue;
      if (credit.transferId) continue;
      if (dayDiff(debit.postedAt, credit.postedAt) > windowDays) continue;
      if (dismissed.has(`${debit.id}|${credit.id}`)) continue;

      const reasons: string[] = [];
      const score = scorePair(debit, credit, reasons);
      if (score < minScore) continue;
      candidates.push({ debit, credit, score, reasons });
    }
  }

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.debit.postedAt.localeCompare(b.debit.postedAt);
  });

  const used = new Set<string>();
  const picked: TransferSuggestion[] = [];
  for (const candidate of candidates) {
    if (used.has(candidate.debit.id) || used.has(candidate.credit.id)) continue;
    used.add(candidate.debit.id);
    used.add(candidate.credit.id);
    picked.push(candidate);
    if (picked.length >= limit) break;
  }
  return picked;
}
