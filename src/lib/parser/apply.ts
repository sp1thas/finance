import Papa from "papaparse";
import { deriveCounterparty, normalizeDescription, normalizeWhitespace } from "./normalize";
import type { ParserSpec } from "./spec";
import { parseAmountValue, parseDateValue, type AmountFormat } from "./values";

export type ParsedTransaction = {
  rowNumber: number;
  postedAt: string;
  valueDate: string | null;
  amountCents: number;
  currency: string;
  description: string;
  counterparty: string;
  balanceCents: number | null;
  raw: string[];
};

export type Anomaly = {
  kind: "missing-column" | "bad-date" | "bad-amount" | "no-description" | "no-rows" | "too-many-bad-rows";
  message: string;
  rowNumber?: number;
  sample?: string;
};

export type ParseResult = {
  header: string[];
  transactions: ParsedTransaction[];
  anomalies: Anomaly[];
  stats: {
    dataRows: number;
    parsed: number;
    skipped: number;
    badDate: number;
    badAmount: number;
  };
};

export function readMatrix(csv: string, spec: ParserSpec): string[][] {
  const result = Papa.parse<string[]>(csv, {
    delimiter: spec.delimiter,
    quoteChar: spec.quoteChar,
    skipEmptyLines: false,
  });
  return (result.data ?? []).map((row) => (Array.isArray(row) ? row.map((cell) => String(cell ?? "")) : []));
}

const isBlankRow = (row: string[]) => row.every((cell) => String(cell ?? "").trim() === "");

export function applyParserSpec(csv: string, spec: ParserSpec): ParseResult {
  const matrix = readMatrix(csv, spec);
  const header = (matrix[spec.headerRow] ?? []).map((cell) =>
    normalizeWhitespace(cell.replace(/^\uFEFF/, "")),
  );
  const anomalies: Anomaly[] = [];
  const transactions: ParsedTransaction[] = [];
  const stats = { dataRows: 0, parsed: 0, skipped: 0, badDate: 0, badAmount: 0 };

  if (header.length === 0) {
    return {
      header,
      transactions,
      anomalies: [{ kind: "no-rows", message: "No header row found at the configured row index" }],
      stats,
    };
  }

  const lookup = new Map<string, number>();
  header.forEach((cell, index) => {
    const key = cell.toLowerCase();
    if (key && !lookup.has(key)) lookup.set(key, index);
  });

  const resolve = (name?: string | null): number | null => {
    if (!name) return null;
    const wanted = normalizeWhitespace(name).toLowerCase();
    if (lookup.has(wanted)) return lookup.get(wanted)!;
    for (const [key, index] of lookup) {
      if (key.includes(wanted) || wanted.includes(key)) return index;
    }
    return null;
  };

  const dateCol = resolve(spec.columns.date);
  const valueDateCol = resolve(spec.columns.valueDate);
  const descriptionCol = resolve(spec.columns.description);
  const counterpartyCol = resolve(spec.columns.counterparty);
  const amountCol = resolve(spec.columns.amount);
  const debitCol = resolve(spec.columns.debit);
  const creditCol = resolve(spec.columns.credit);
  const feeCol = resolve(spec.columns.fee);
  const balanceCol = resolve(spec.columns.balance);
  const statusCol = resolve(spec.columns.status);
  const currencyCol = resolve(spec.columns.currency);

  if (dateCol === null) {
    anomalies.push({
      kind: "missing-column",
      message: `Date column "${spec.columns.date}" is not in the header`,
    });
  }
  if (amountCol === null && debitCol === null && creditCol === null) {
    anomalies.push({
      kind: "missing-column",
      message: "No amount, debit, or credit column matched the header",
    });
  }
  if (descriptionCol === null && counterpartyCol === null && !spec.descriptionTemplate) {
    anomalies.push({
      kind: "missing-column",
      message: "No description column matched the header",
    });
  }
  if (anomalies.length > 0) {
    return { header, transactions, anomalies, stats };
  }

  const amountFormat: AmountFormat = {
    decimal: spec.decimalFormat,
    thousands: spec.thousandsSeparator,
  };
  const keepStatuses = (spec.statusFilter?.keep ?? [])
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  const cell = (row: string[], index: number | null): string =>
    index === null ? "" : String(row[index] ?? "").trim();

  const badDateSamples: string[] = [];

  for (let index = spec.dataStartRow; index < matrix.length; index += 1) {
    const row = matrix[index] ?? [];
    if (isBlankRow(row)) {
      if (spec.stopOnEmptyRow) break;
      stats.skipped += 1;
      continue;
    }
    stats.dataRows += 1;

    // A short row is usually a footer, not a transaction.
    if (row.length < 2) {
      stats.skipped += 1;
      continue;
    }

    if (keepStatuses.length > 0 && statusCol !== null) {
      const status = cell(row, statusCol).toLowerCase();
      if (!keepStatuses.includes(status)) {
        stats.skipped += 1;
        continue;
      }
    }

    const rawDate = cell(row, dateCol);
    const postedAt = parseDateValue(rawDate, spec.dateFormat);
    if (!postedAt) {
      stats.skipped += 1;
      stats.badDate += 1;
      if (badDateSamples.length < 5 && rawDate) badDateSamples.push(rawDate);
      continue;
    }

    let amountCents: number | null = null;
    if (amountCol !== null) amountCents = parseAmountValue(cell(row, amountCol), amountFormat);
    if (amountCents === null && (debitCol !== null || creditCol !== null)) {
      const debit = debitCol === null ? null : parseAmountValue(cell(row, debitCol), amountFormat);
      const credit = creditCol === null ? null : parseAmountValue(cell(row, creditCol), amountFormat);
      if (debit !== null) {
        amountCents = (amountCents ?? 0) + (spec.debitIsNegative ? -Math.abs(debit) : debit);
      }
      if (credit !== null) amountCents = (amountCents ?? 0) + Math.abs(credit);
    }
    if (amountCents === null) {
      stats.skipped += 1;
      stats.badAmount += 1;
      continue;
    }

    if (spec.feeHandling === "subtract" && feeCol !== null) {
      const fee = parseAmountValue(cell(row, feeCol), amountFormat);
      if (fee !== null) amountCents -= fee;
    }

    if (spec.signConvention === "invert") amountCents = -amountCents;

    let description = "";
    if (spec.descriptionTemplate) {
      description = spec.descriptionTemplate.replace(/\{([^}]+)\}/g, (_match, name: string) => {
        const column = resolve(name);
        return column === null ? "" : cell(row, column);
      });
    }
    if (!description) description = cell(row, descriptionCol);
    if (!description) description = cell(row, counterpartyCol);
    if (!description) {
      stats.skipped += 1;
      continue;
    }

    const counterpartyRaw = cell(row, counterpartyCol) || description;

    transactions.push({
      rowNumber: index + 1,
      postedAt,
      valueDate: valueDateCol === null ? null : parseDateValue(cell(row, valueDateCol), spec.dateFormat),
      amountCents,
      currency: cell(row, currencyCol) || spec.currency || "EUR",
      description: normalizeDescription(description),
      counterparty: deriveCounterparty(counterpartyRaw),
      balanceCents:
        balanceCol === null ? null : parseAmountValue(cell(row, balanceCol), amountFormat),
      raw: row,
    });
    stats.parsed += 1;
  }

  if (stats.badDate > 0) {
    anomalies.push({
      kind: "bad-date",
      message: `${stats.badDate} row(s) did not match the ${spec.dateFormat} date format and were skipped`,
      sample: badDateSamples.join(", "),
    });
  }
  if (stats.badAmount > 0) {
    anomalies.push({
      kind: "bad-amount",
      message: `${stats.badAmount} row(s) had an unreadable amount and were skipped`,
    });
  }
  if (transactions.length === 0) {
    anomalies.push({ kind: "no-rows", message: "The parser produced no transactions" });
  } else if (stats.badDate > transactions.length * 0.2) {
    anomalies.push({
      kind: "too-many-bad-rows",
      message: "More than 20% of rows failed to parse; the date format is probably wrong",
    });
  }

  return { header, transactions, anomalies, stats };
}

export function hasBlockingAnomalies(result: ParseResult): boolean {
  return result.anomalies.some((anomaly) =>
    ["missing-column", "no-rows", "too-many-bad-rows"].includes(anomaly.kind),
  );
}
