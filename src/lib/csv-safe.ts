// Spreadsheet apps evaluate a cell that starts with one of these as a formula.
// Bank text is attacker-controlled, so text cells get a leading single quote.
const FORMULA_START = /^[=+\-@\t\r\n]/;

/** Columns holding real numbers; a leading "-" there is a sign, not a formula. */
export const NUMERIC_COLUMNS: ReadonlySet<string> = new Set(["amount", "confidence", "statement_row"]);

export function neutraliseCell(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value;
}

export function neutraliseRecord<T extends Record<string, string>>(record: T): T {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(record)) {
    out[key] = NUMERIC_COLUMNS.has(key) ? value : neutraliseCell(value);
  }
  return out as T;
}
