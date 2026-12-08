import Papa from "papaparse";
import { headerSignature, parserSpecSchema, type ParserSpec } from "./spec";
import { guessAmountFormat, guessDateFormat } from "./values";
import { normalizeWhitespace } from "./normalize";

type Field =
  | "date"
  | "valueDate"
  | "description"
  | "counterparty"
  | "amount"
  | "debit"
  | "credit"
  | "fee"
  | "balance"
  | "status"
  | "currency"
  | "reference";

const SYNONYMS: Record<Field, string[]> = {
  date: [
    "date",
    "ημ/νια κινησης",
    "ημ/νια",
    "ημερομηνια κινησης",
    "ημερομηνια συναλλαγης",
    "ημερομηνια",
    "started date",
    "transaction date",
    "booking date",
    "posted date",
    "ημερομηνια εκτελεσης",
  ],
  valueDate: ["value date", "completed date", "ημ/νια αξιας", "ημερομηνια αξιας"],
  description: [
    "description",
    "περιγραφη",
    "αιτιολογια",
    "details",
    "πληροφοριες",
    "κατηγορια",
    "transaction description",
    "description details",
  ],
  counterparty: ["counterparty", "merchant", "beneficiary", "δικαιουχος", "αντισυμβαλλομενος"],
  amount: ["amount", "ποσο", "αξια", "value", "transaction amount", "ποσο συναλλαγης"],
  debit: ["debit", "χρεωση", "χρεωσεις", "debit amount", "ποσο χρεωσης", "εκταμιευση"],
  credit: ["credit", "πιστωση", "πιστωσεις", "credit amount", "ποσο πιστωσης", "καταθεση"],
  fee: ["fee", "commission", "προμηθεια", "χρεωση προμηθειας", "εξοδα"],
  balance: ["balance", "υπολοιπο", "running balance", "υπολοιπο μετα την κινηση"],
  status: ["state", "status", "κατασταση", "status of transaction"],
  currency: ["currency", "νομισμα", "ccy", "currency code"],
  reference: ["reference", "transaction id", "αριθμος συναλλαγης", "κωδικος συναλλαγης"],
};

const ASSIGNMENT_ORDER: Field[] = [
  "date",
  "valueDate",
  "amount",
  "debit",
  "credit",
  "description",
  "counterparty",
  "fee",
  "balance",
  "status",
  "currency",
  "reference",
];

function fold(value: string): string {
  return normalizeWhitespace(value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

function scoreCell(cell: string, synonyms: string[]): number {
  const folded = fold(cell);
  let best = 0;
  for (const synonym of synonyms) {
    if (folded === synonym) best = Math.max(best, 100);
    else if (folded.startsWith(synonym)) best = Math.max(best, 60);
    else if (folded.includes(synonym)) best = Math.max(best, 30);
  }
  return best;
}

function detectDelimiter(csv: string): string {
  const preview = Papa.parse<string[]>(csv, { preview: 5, skipEmptyLines: true });
  const guessed = preview.meta?.delimiter;
  if (guessed && guessed !== "") return guessed;
  const lines = csv.split(/\r?\n/).filter((line) => line.trim()).slice(0, 6);
  const candidates = [";", ",", "\t", "|"];
  let best = ",";
  let bestScore = 0;
  for (const candidate of candidates) {
    const counts = lines
      .map((line) => line.split(candidate).length)
      .filter((count) => count > 1);
    const score = counts.length > 0 ? Math.min(...counts) : 0;
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

function findHeaderRow(rows: string[][]): number {
  let bestRow = 0;
  let bestScore = -1;
  const limit = Math.min(rows.length, 12);
  for (let index = 0; index < limit; index += 1) {
    const row = rows[index] ?? [];
    const cells = row.filter((cell) => cell.trim() !== "");
    if (cells.length < 2) continue;
    const numeric = cells.filter((cell) => /^[\d.,\s-]+$/.test(cell)).length;
    if (numeric / cells.length > 0.4) continue;
    let score = 0;
    for (const field of Object.keys(SYNONYMS) as Field[]) {
      for (const cell of cells) score += scoreCell(cell, SYNONYMS[field]);
    }
    score += cells.length;
    if (score > bestScore) {
      bestScore = score;
      bestRow = index;
    }
  }
  return bestRow;
}

/** The spec schema's upper bound for dataStartRow. */
const MAX_DATA_START_ROW = 200;

export type GuessResult = {
  spec: ParserSpec;
  header: string[];
  headerRow: number;
  dataStartRow: number;
  sampleRows: string[][];
  confidence: "high" | "low";
  notes: string[];
  signature: string;
};

/**
 * Heuristic first pass. It gives the wizard something usable with no API key,
 * and gives the LLM a head start when one is configured.
 */
export function guessSpec(csv: string): GuessResult {
  const delimiter = detectDelimiter(csv);
  const parsed = Papa.parse<string[]>(csv, { delimiter, skipEmptyLines: false });
  const rows = (parsed.data ?? []).map((row) => (Array.isArray(row) ? row.map(String) : []));
  const notes: string[] = [];

  const headerRow = findHeaderRow(rows);
  const header = (rows[headerRow] ?? []).map((cell) => normalizeWhitespace(cell.replace(/^\uFEFF/, "")));

  const taken = new Set<number>();
  const assigned: Partial<Record<Field, string>> = {};

  for (const field of ASSIGNMENT_ORDER) {
    let bestIndex = -1;
    let bestScore = 0;
    header.forEach((cell, index) => {
      if (taken.has(index) || !cell) return;
      const score = scoreCell(cell, SYNONYMS[field]);
      if (score > bestScore) {
        bestScore = score;
        bestIndex = index;
      }
    });
    if (bestIndex >= 0) {
      assigned[field] = header[bestIndex];
      taken.add(bestIndex);
    }
  }

  if (!assigned.date) {
    assigned.date = header[0] || "Date";
    notes.push("Date column guessed from position; check the preview.");
  }
  if (!assigned.amount && !assigned.debit && !assigned.credit) {
    const numericColumn = header.findIndex((cell, index) => {
      if (taken.has(index)) return false;
      return rows
        .slice(headerRow + 1, headerRow + 6)
        .some((row) => /^[-+(]?[\d.,\s€]+\)?$/.test(row[index] ?? ""));
    });
    if (numericColumn >= 0) {
      // An unnamed column cannot be referenced by a spec; fall back to a placeholder.
      assigned.amount = header[numericColumn] || "Amount";
      taken.add(numericColumn);
    } else {
      assigned.amount = header[header.length - 1] || "Amount";
    }
    notes.push("Amount column guessed from position; check the preview.");
  }
  if (!assigned.description) {
    const textColumn = header.findIndex(
      (cell, index) =>
        !taken.has(index) &&
        cell &&
        !["date", "valueDate", "amount", "debit", "credit", "balance"].includes(cell),
    );
    if (textColumn >= 0) {
      assigned.description = header[textColumn];
      taken.add(textColumn);
    }
  }

  if (!assigned.description && !assigned.counterparty) {
    // Keep the guess valid: a placeholder the preview reports as a missing column, for the owner to fix.
    assigned.description = "Description";
    notes.push("No description column found; pick one before importing.");
  }

  let dataStartRow = headerRow + 1;
  while (
    dataStartRow < MAX_DATA_START_ROW &&
    dataStartRow < rows.length &&
    (rows[dataStartRow] ?? []).every((cell) => String(cell ?? "").trim() === "")
  ) {
    dataStartRow += 1;
  }

  const sampleRows = rows.slice(dataStartRow, dataStartRow + 40).filter((row) => row.some((cell) => cell !== ""));

  const dateIndex = header.indexOf(assigned.date ?? "");
  const dateSamples = sampleRows.map((row) => row[dateIndex] ?? "").filter(Boolean);
  const amountSamples = header
    .map((cell, index) => ({ cell, index }))
    .filter(({ cell }) => cell === assigned.amount || cell === assigned.debit || cell === assigned.credit)
    .flatMap(({ index }) => sampleRows.map((row) => row[index] ?? ""))
    .filter(Boolean);

  const amountFormat = guessAmountFormat(amountSamples);
  const dateFormat = guessDateFormat(dateSamples);

  const statusValues = sampleRows
    .map((row) => {
      const index = header.indexOf(assigned.status ?? "");
      return index >= 0 ? (row[index] ?? "").trim().toUpperCase() : "";
    })
    .filter(Boolean);
  const uniqueStatuses = [...new Set(statusValues)];
  const statusFilter =
    uniqueStatuses.length > 1 && uniqueStatuses.includes("COMPLETED")
      ? { keep: ["COMPLETED"] }
      : null;
  if (statusFilter) notes.push("Only COMPLETED rows will be kept.");

  if (amountSamples.some((sample) => /-/.test(sample)) && assigned.amount) {
    notes.push("Amounts include negatives; sign is used as printed.");
  }

  const spec = parserSpecSchema.parse({
    delimiter,
    quoteChar: '"',
    headerRow,
    dataStartRow,
    stopOnEmptyRow: false,
    columns: {
      date: assigned.date,
      valueDate: assigned.valueDate ?? null,
      description: assigned.description ?? null,
      counterparty: assigned.counterparty ?? null,
      amount: assigned.amount ?? null,
      debit: assigned.debit ?? null,
      credit: assigned.credit ?? null,
      fee: assigned.fee ?? null,
      balance: assigned.balance ?? null,
      status: assigned.status ?? null,
      currency: assigned.currency ?? null,
      reference: assigned.reference ?? null,
    },
    dateFormat,
    decimalFormat: amountFormat.decimal,
    thousandsSeparator: amountFormat.thousands,
    signConvention: "as-is",
    debitIsNegative: true,
    statusFilter,
    feeHandling: assigned.fee ? "subtract" : "ignore",
    descriptionTemplate: null,
    currency: "EUR",
  });

  const confidence = assigned.date && (assigned.amount || assigned.debit || assigned.credit) ? "high" : "low";

  return {
    spec,
    header,
    headerRow,
    dataStartRow,
    sampleRows,
    confidence,
    notes,
    signature: headerSignature(header),
  };
}

/** A compact, token-cheap view of the file for the LLM. */
export function sampleForPrompt(csv: string, maxRows = 25): {
  header: string[];
  rows: string[][];
  delimiter: string;
  totalRows: number;
} {
  const delimiter = detectDelimiter(csv);
  const parsed = Papa.parse<string[]>(csv, { delimiter, skipEmptyLines: false });
  const rows = (parsed.data ?? []).map((row) => (Array.isArray(row) ? row.map(String) : []));
  const headerRow = findHeaderRow(rows);
  return {
    header: (rows[headerRow] ?? []).map((cell) => normalizeWhitespace(cell.replace(/^\uFEFF/, ""))),
    rows: rows.slice(headerRow + 1, headerRow + 1 + maxRows),
    delimiter,
    totalRows: rows.length,
  };
}
