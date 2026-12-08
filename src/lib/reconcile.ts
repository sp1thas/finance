/**
 * Balance reconciliation, pure and in integer cents. A statement may carry an
 * opening and a closing balance (typed by the owner or read from the file's
 * balance column). Its transactions in the ledger must add up to the change
 * between the two, and one statement's closing balance must be the next one's
 * opening balance. Transfers count here: they move real money in and out of
 * the account, unlike spend and income totals where they are excluded.
 */

export type BalanceRow = { amountCents: number; balanceCents: number | null };

export type FileBalances = { openingCents: number; closingCents: number };

/**
 * Reads opening and closing balances from a statement's running-balance
 * column, in file order. The file may list rows oldest first or newest first;
 * the balances are only trusted when every row agrees with its neighbour in
 * one of those orders (previous balance + amount = balance). Anything else
 * returns null and the owner can type the balances in.
 */
export function balancesFromRows(rows: readonly BalanceRow[]): FileBalances | null {
  if (rows.length === 0) return null;
  if (rows.some((row) => row.balanceCents === null || !Number.isSafeInteger(row.balanceCents))) return null;
  const balance = (index: number) => rows[index].balanceCents as number;

  let forward = true;
  let backward = true;
  for (let index = 1; index < rows.length; index += 1) {
    if (balance(index - 1) + rows[index].amountCents !== balance(index)) forward = false;
    if (balance(index) + rows[index - 1].amountCents !== balance(index - 1)) backward = false;
  }
  const last = rows.length - 1;
  // A single row satisfies both orders; it reads the same either way.
  if (forward) return { openingCents: balance(0) - rows[0].amountCents, closingCents: balance(last) };
  if (backward) return { openingCents: balance(last) - rows[last].amountCents, closingCents: balance(0) };
  return null;
}

export type StatementBalanceInput = {
  id: string;
  /** First and last booking date of the statement's rows (YYYY-MM-DD), null when it has none. */
  periodStart: string | null;
  periodEnd: string | null;
  openingCents: number | null;
  closingCents: number | null;
  /** Sum of the statement's transactions as they stand in the ledger. */
  movementCents: number;
  /** Tie-breaker for statements covering the same dates. */
  importedAt?: string | null;
};

export type StatementStatus = "ok" | "mismatch" | "incomplete";

export type StatementReconciliation = StatementBalanceInput & {
  /** closing − opening, when both are known. */
  expectedChangeCents: number | null;
  /** movement − expected change; non-zero means the ledger is missing or has extra rows. */
  differenceCents: number | null;
  status: StatementStatus;
  /** This statement's dates overlap the previous one, so their balances are not compared. */
  overlapsPrevious: boolean;
  /** opening − previous balance, when both are known and the dates do not overlap. Non-zero is a gap. */
  gapCents: number | null;
  /** Account balance after this statement: its closing balance, or carried forward from what is known. */
  runningBalanceCents: number | null;
};

export type AccountReconciliation = {
  statements: StatementReconciliation[];
  /** Latest known running balance and the date it applies to. */
  balanceCents: number | null;
  balanceDate: string | null;
  mismatches: number;
  gaps: number;
};

function compare(a: StatementBalanceInput, b: StatementBalanceInput): number {
  const start = (a.periodStart ?? "").localeCompare(b.periodStart ?? "");
  if (start !== 0) return start;
  const end = (a.periodEnd ?? "").localeCompare(b.periodEnd ?? "");
  if (end !== 0) return end;
  return (a.importedAt ?? "").localeCompare(b.importedAt ?? "");
}

/**
 * Orders an account's statements by their dates and flags two problems: a
 * statement whose ledger rows do not add up to its balance change, and a gap
 * between one statement's balance and the next one's opening balance.
 * Statements without any rows are left out.
 */
export function reconcileAccount(inputs: readonly StatementBalanceInput[]): AccountReconciliation {
  const ordered = inputs.filter((input) => input.periodStart && input.periodEnd).sort(compare);
  const statements: StatementReconciliation[] = [];
  let previous: StatementReconciliation | null = null;
  let mismatches = 0;
  let gaps = 0;

  for (const input of ordered) {
    const expectedChangeCents =
      input.openingCents !== null && input.closingCents !== null ? input.closingCents - input.openingCents : null;
    const differenceCents = expectedChangeCents === null ? null : input.movementCents - expectedChangeCents;
    const status: StatementStatus = differenceCents === null ? "incomplete" : differenceCents === 0 ? "ok" : "mismatch";
    if (status === "mismatch") mismatches += 1;

    // Touching dates (one ends the day the next starts) still chain: no row is shared.
    const overlapsPrevious = previous !== null && (input.periodStart as string) < (previous.periodEnd as string);
    const carried = previous !== null && !overlapsPrevious ? previous.runningBalanceCents : null;
    const gapCents = input.openingCents !== null && carried !== null ? input.openingCents - carried : null;
    if (gapCents !== null && gapCents !== 0) gaps += 1;

    let runningBalanceCents: number | null = null;
    if (input.closingCents !== null) runningBalanceCents = input.closingCents;
    else if (input.openingCents !== null) runningBalanceCents = input.openingCents + input.movementCents;
    else if (carried !== null) runningBalanceCents = carried + input.movementCents;

    const result: StatementReconciliation = {
      ...input,
      expectedChangeCents,
      differenceCents,
      status,
      overlapsPrevious,
      gapCents,
      runningBalanceCents,
    };
    statements.push(result);
    previous = result;
  }

  const latest = [...statements].reverse().find((statement) => statement.runningBalanceCents !== null);
  return {
    statements,
    balanceCents: latest?.runningBalanceCents ?? null,
    balanceDate: latest?.periodEnd ?? null,
    mismatches,
    gaps,
  };
}
