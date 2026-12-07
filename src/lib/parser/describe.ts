import type { ParserSpec } from "./spec";

const DELIMITERS: Record<string, string> = {
  ",": "comma",
  ";": "semicolon",
  "\t": "tab",
  "|": "pipe",
};

/** A readable description of a spec, used as the starting prompt without an LLM. */
export function describeSpec(spec: ParserSpec): string {
  const delimiter = DELIMITERS[spec.delimiter] ?? `"${spec.delimiter}"`;
  const columns = spec.columns;
  const parts: string[] = [
    `${delimiter[0].toUpperCase()}${delimiter.slice(1)}-separated CSV. The header sits on row ${spec.headerRow + 1}, and data starts on row ${spec.dataStartRow + 1}.`,
    `The movement date is the "${columns.date}" column, printed as ${spec.dateFormat}.`,
  ];

  if (columns.amount) {
    parts.push(
      `The signed amount is "${columns.amount}", using ${spec.decimalFormat === "comma" ? "a decimal comma" : "a decimal point"}${
        spec.thousandsSeparator === "none" ? "" : ` and a ${spec.thousandsSeparator} thousands separator`
      }.`,
    );
  } else {
    parts.push(
      `Amounts are split across ${columns.debit ? `"${columns.debit}" (out)` : ""}${
        columns.debit && columns.credit ? " and " : ""
      }${columns.credit ? `"${columns.credit}" (in)` : ""}.`,
    );
  }

  if (spec.signConvention === "invert") parts.push("Every amount is multiplied by -1 because the file prints outflows as positive.");
  if (columns.description) parts.push(`The narration is "${columns.description}".`);
  if (columns.counterparty) parts.push(`The counterparty is "${columns.counterparty}".`);
  if (columns.valueDate) parts.push(`The value date is "${columns.valueDate}".`);
  if (columns.balance) parts.push(`The running balance is "${columns.balance}".`);
  if (spec.descriptionTemplate) parts.push(`The description is built from the template ${spec.descriptionTemplate}.`);
  if (spec.feeHandling === "subtract" && columns.fee) {
    parts.push(`The "${columns.fee}" fee is subtracted from the amount.`);
  }
  if (spec.statusFilter?.keep?.length) {
    parts.push(`Only rows whose "${columns.status}" is ${spec.statusFilter.keep.join(" or ")} are kept.`);
  }
  parts.push("Footers, totals and blank rows are skipped; each remaining row is one transaction.");

  return parts.join(" ");
}

export function delimiterLabel(delimiter: string): string {
  return DELIMITERS[delimiter] ?? delimiter;
}
