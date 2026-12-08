const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function money(cents: number, currency = "EUR"): string {
  const sign = cents < 0 ? "−" : "";
  const absolute = Math.abs(Math.round(cents));
  const whole = Math.floor(absolute / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = String(absolute % 100).padStart(2, "0");
  const symbols: Record<string, string> = { EUR: "€", USD: "$", GBP: "£" };
  const symbol = symbols[currency] ?? `${currency} `;
  return `${sign}${symbol}${whole}.${fraction}`;
}

export function moneyRounded(cents: number, currency = "EUR"): string {
  return money(Math.round(cents / 100) * 100, currency);
}

export function displayDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return iso;
  return `${String(day).padStart(2, "0")} ${MONTHS[month - 1]} ${year}`;
}

export function monthLabel(iso: string): string {
  const [year, month] = iso.slice(0, 7).split("-").map(Number);
  return `${MONTHS[(month ?? 1) - 1]} ${year}`;
}

export function percent(value: number | null | undefined): string {
  if (value == null) return "—";
  return `${Math.round(value * 100)}%`;
}

export function titleCase(value: string): string {
  return value
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export function plural(count: number, word: string, suffix = "s"): string {
  return `${count} ${word}${count === 1 ? "" : suffix}`;
}

/**
 * Reads an amount typed by the owner into integer cents without going through
 * floating point: an optional sign, digits, and up to two decimals after `.`
 * or `,`. Spaces and apostrophes are ignored, so "1 234,56" works; other
 * grouping is not guessed. Empty input is null; anything else unreadable is
 * undefined.
 */
export function parseCentsInput(text: string): number | null | undefined {
  const value = text
    .replace(/[\s' ]/g, "")
    .replace(/^\+/, "")
    .replace(/^[−–]/, "-");
  if (value === "") return null;
  const match = /^(-?)(\d{1,12})(?:[.,](\d{1,2}))?$/.exec(value);
  if (!match) return undefined;
  const cents = Number(match[2]) * 100 + Number((match[3] ?? "").padEnd(2, "0"));
  return match[1] === "-" ? -cents : cents;
}

/** Cents as a plain editable amount ("-1234.50"), the inverse of parseCentsInput. */
export function centsToInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  const absolute = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}

export function statusTone(status: string): "accent" | "warn" | "neutral" | "danger" | "info" {
  switch (status) {
    case "approved":
      return "accent";
    case "suggested":
      return "warn";
    case "excluded":
      return "danger";
    default:
      return "neutral";
  }
}
