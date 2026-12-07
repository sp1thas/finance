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
