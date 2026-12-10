export const DATE_FORMATS = [
  "YYYY-MM-DD",
  "DD/MM/YYYY",
  "DD-MM-YYYY",
  "DD.MM.YYYY",
  "MM/DD/YYYY",
  "DD/MM/YY",
  "DD.MM.YY",
  "YYYY/MM/DD",
] as const;

export type DateFormat = (typeof DATE_FORMATS)[number];

export type AmountFormat = {
  decimal: "dot" | "comma";
  thousands: "none" | "dot" | "comma" | "space";
};

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

function validDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Parse a bank-printed date into ISO. Returns null when it is not a date. */
export function parseDateValue(raw: string, format: DateFormat): string | null {
  if (!raw) return null;
  const text = raw
    .replace(/\u00a0/g, " ")
    .trim()
    .split(/[ T]/)[0]
    .replace(/\.$/, "");

  if (ISO.test(text)) {
    const [, y, m, d] = ISO.exec(text)!;
    return validDate(Number(y), Number(m), Number(d));
  }

  const separator = format.includes("/") ? "/" : format.includes(".") ? "." : format.includes("-") ? "-" : "";
  if (!separator) return null;
  const parts = text.split(separator).map((part) => part.trim());
  if (parts.length !== 3 || parts.some((part) => !/^\d{1,4}$/.test(part))) return null;

  const order = format
    .split(separator)
    .map((token) => token.toUpperCase());
  const numbers: Record<string, number> = {};
  for (const [index, token] of order.entries()) {
    const part = parts[index];
    // The year must have exactly the digits the format names: "26" read with a
    // four-digit-year format is not the year 0026, and "2026" is not a "YY".
    if (token === "YYYY" || token === "YY") {
      if (part.length !== token.length) return null;
      numbers.Y = Number(part);
    }
    if (token === "MM") numbers.M = Number(part);
    if (token === "DD") numbers.D = Number(part);
  }
  let year = numbers.Y;
  if (format.includes("YY") && !format.includes("YYYY")) {
    // Two-digit years pivot at 70: 00-69 are 20xx, 70-99 are 19xx.
    year += year < 70 ? 2000 : 1900;
  }
  if (!year || !numbers.M || !numbers.D) return null;
  return validDate(year, numbers.M, numbers.D);
}

/**
 * Parse a printed amount into integer cents. Handles european decimals,
 * thousands separators, parentheses negatives, trailing minus and currency
 * symbols.
 */
export function parseAmountValue(raw: string, format: AmountFormat): number | null {
  if (raw == null) return null;
  let text = String(raw).replace(/\u00a0/g, " ").trim();
  if (!text) return null;

  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (/-\s*$/.test(text)) {
    negative = true;
    text = text.replace(/-\s*$/, "");
  }
  if (text.includes("-")) {
    negative = true;
    text = text.replace(/-/g, "");
  }
  text = text.replace(/[^\d.,]/g, "");
  if (!text) return null;

  const thousands = format.thousands === format.decimal ? "none" : format.thousands;
  if (thousands === "dot") text = text.replace(/\./g, "");
  if (thousands === "comma") text = text.replace(/,/g, "");
  if (format.decimal === "comma") text = text.replace(/,/g, ".");
  text = text.replace(/\s/g, "");

  if (!/^\d*(\.\d*)?$/.test(text) || text === "" || text === ".") return null;
  const value = Number(text);
  if (!Number.isFinite(value)) return null;

  const cents = Math.round(Number(value.toFixed(6)) * 100);
  return negative ? -cents : cents;
}

/** Pick the most likely decimal convention from a column of raw values. */
export function guessAmountFormat(values: string[]): AmountFormat {
  const samples = values.filter(Boolean).slice(0, 200);
  let commaDecimal = 0;
  let dotDecimal = 0;
  let thousandsDot = 0;
  let thousandsComma = 0;

  for (const sample of samples) {
    const text = sample.replace(/[^\d.,]/g, "");
    if (!text) continue;
    const lastComma = text.lastIndexOf(",");
    const lastDot = text.lastIndexOf(".");
    if (lastComma > lastDot && lastComma === text.length - 3) commaDecimal += 1;
    if (lastDot > lastComma && lastDot === text.length - 3) dotDecimal += 1;
    if (/,\d{3}\b/.test(text)) thousandsComma += 1;
    if (/\.\d{3}\b/.test(text)) thousandsDot += 1;
  }

  const decimal = commaDecimal > dotDecimal ? "comma" : "dot";
  let thousands: AmountFormat["thousands"] = "none";
  if (decimal === "comma" && thousandsDot > 0) thousands = "dot";
  if (decimal === "dot" && thousandsComma > 0) thousands = "comma";
  return { decimal, thousands };
}

/** Guess a date format from sample values. */
export function guessDateFormat(values: string[]): DateFormat {
  const samples = values.filter(Boolean).slice(0, 200);
  for (const sample of samples) {
    const text = sample.trim().split(/[ T]/)[0];
    if (ISO.test(text)) return "YYYY-MM-DD";
    const match = /^(\d{1,4})([/.-])(\d{1,2})\2(\d{1,4})$/.exec(text);
    if (!match) continue;
    const [, first, separator, second, third] = match;
    if (first.length === 4) return separator === "/" ? "YYYY/MM/DD" : "YYYY-MM-DD";
    if (third.length === 2) {
      if (separator === "/") return "DD/MM/YY";
      if (separator === ".") return "DD.MM.YY";
    }
    if (separator === "/" && Number(first) <= 12 && Number(second) > 12) return "MM/DD/YYYY";
    return separator === "/" ? "DD/MM/YYYY" : separator === "." ? "DD.MM.YYYY" : "DD-MM-YYYY";
  }
  return "YYYY-MM-DD";
}
