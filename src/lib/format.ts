import type { Locale } from "@/lib/i18n/config";

/**
 * Locale-aware display helpers. Every function defaults to English, so code
 * that does not know the reader's locale (exports, MCP, logs) keeps one stable
 * format. Month names are tables rather than Intl output so they do not drift
 * with the ICU version (en-GB "Sept" vs "Sep"). Pages and components normally
 * use the bound versions from `getFormat()` / `useFormat()` in `src/lib/i18n`.
 */

const MONTHS: Record<Locale, { short: string[]; long: string[]; shortInDate: string[] }> = {
  en: {
    short: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    long: [
      "January",
      "February",
      "March",
      "April",
      "May",
      "June",
      "July",
      "August",
      "September",
      "October",
      "November",
      "December",
    ],
    shortInDate: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  },
  el: {
    // Standalone (nominative) forms for "Μάι 2026"; genitive forms after a day, as in "05 Μαΐ 2026".
    short: ["Ιαν", "Φεβ", "Μάρ", "Απρ", "Μάι", "Ιούν", "Ιούλ", "Αύγ", "Σεπ", "Οκτ", "Νοέ", "Δεκ"],
    long: [
      "Ιανουάριος",
      "Φεβρουάριος",
      "Μάρτιος",
      "Απρίλιος",
      "Μάιος",
      "Ιούνιος",
      "Ιούλιος",
      "Αύγουστος",
      "Σεπτέμβριος",
      "Οκτώβριος",
      "Νοέμβριος",
      "Δεκέμβριος",
    ],
    shortInDate: ["Ιαν", "Φεβ", "Μαρ", "Απρ", "Μαΐ", "Ιουν", "Ιουλ", "Αυγ", "Σεπ", "Οκτ", "Νοε", "Δεκ"],
  },
};

const SEPARATORS: Record<Locale, { group: string; decimal: string }> = {
  en: { group: ",", decimal: "." },
  el: { group: ".", decimal: "," },
};

const SYMBOLS: Record<string, string> = { EUR: "€", USD: "$", GBP: "£" };

function groupDigits(digits: string, separator: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
}

/** Integer cents as money: "€1,234.56" in English, "1.234,56 €" in Greek. Negative amounts use a true minus. */
export function money(cents: number, currency = "EUR", locale: Locale = "en"): string {
  const sign = cents < 0 ? "−" : "";
  const absolute = Math.abs(Math.round(cents));
  const { group, decimal } = SEPARATORS[locale];
  const whole = groupDigits(Math.floor(absolute / 100).toString(), group);
  const fraction = String(absolute % 100).padStart(2, "0");
  const symbol = SYMBOLS[currency];
  if (locale === "el") return `${sign}${whole}${decimal}${fraction} ${symbol ?? currency}`;
  return `${sign}${symbol ?? `${currency} `}${whole}${decimal}${fraction}`;
}

export function moneyRounded(cents: number, currency = "EUR", locale: Locale = "en"): string {
  return money(Math.round(cents / 100) * 100, currency, locale);
}

/** A plain number with the locale's separators: 1,234.5 or 1.234,5. */
export function number(value: number, locale: Locale = "en", fractionDigits = 0): string {
  const { group, decimal } = SEPARATORS[locale];
  const [whole, fraction] = Math.abs(value).toFixed(fractionDigits).split(".");
  const sign = value < 0 && Number(Math.abs(value).toFixed(fractionDigits)) !== 0 ? "−" : "";
  return `${sign}${groupDigits(whole, group)}${fraction ? `${decimal}${fraction}` : ""}`;
}

export function displayDate(iso: string | null | undefined, locale: Locale = "en"): string {
  if (!iso) return "—";
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return iso;
  return `${String(day).padStart(2, "0")} ${MONTHS[locale].shortInDate[month - 1]} ${year}`;
}

/** A timestamp in the reader's local time: "05 Mar 2026, 14:07". */
export function displayDateTime(iso: string | null | undefined, locale: Locale = "en"): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (value: number) => String(value).padStart(2, "0");
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${displayDate(day, locale)}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function monthLabel(iso: string, locale: Locale = "en"): string {
  const [year, month] = iso.slice(0, 7).split("-").map(Number);
  return `${MONTHS[locale].short[(month ?? 1) - 1]} ${year}`;
}

/** Month 1-12 as a name: "Mar" or "March", "Μάρ" or "Μάρτιος". */
export function monthName(month: number, locale: Locale = "en", style: "short" | "long" = "long"): string {
  return MONTHS[locale][style][(((month - 1) % 12) + 12) % 12];
}

export function percent(value: number | null | undefined, locale: Locale = "en"): string {
  if (value == null) return "—";
  return `${number(Math.round(value * 100), locale)}%`;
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
