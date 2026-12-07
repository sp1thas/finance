export type BudgetStatusRow = {
  categoryPath: string;
  label: string;
  capCents: number;
  spentCents: number;
  remainingCents: number;
  usedPct: number;
  over: boolean;
};

export type BudgetStatus = {
  month: string;
  start: string;
  end: string;
  rows: BudgetStatusRow[];
  totalCapCents: number;
  totalSpentCents: number;
};

export function monthWindow(month: string): { start: string; end: string } {
  const [year, index] = month.split("-").map(Number);
  const start = new Date(Date.UTC(year, index - 1, 1));
  const end = new Date(Date.UTC(year, index, 0));
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
  };
}

export function currentMonth(today: string = new Date().toISOString()): string {
  return today.slice(0, 7);
}

export function budgetProgress(capCents: number, spentCents: number) {
  const usedPct = capCents > 0 ? spentCents / capCents : 0;
  return {
    remainingCents: capCents - spentCents,
    usedPct,
    over: spentCents > capCents,
  };
}

/** Sums spend for a budget path and every category below it. */
export function sumForPath(
  spendByPath: Map<string, number>,
  categoryPath: string,
): number {
  let total = 0;
  for (const [path, cents] of spendByPath) {
    if (path === categoryPath || path.startsWith(`${categoryPath}:`)) total += cents;
  }
  return total;
}
