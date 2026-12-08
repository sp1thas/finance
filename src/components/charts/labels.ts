import { OTHER_KEY, UNCATEGORIZED_KEY, type Granularity } from "@/lib/analytics/aggregate";
import type { Formatter, Translator } from "@/lib/i18n/translate";

/**
 * Locale-aware labels for analytics buckets and series. `aggregate` stays pure
 * and English; pages relabel from the stable keys ("2026-03", "2026-W12",
 * "2026-Q1", "__uncategorized") before rendering.
 */

export function bucketLabel(key: string, granularity: Granularity, fmt: Formatter, t: Translator<"analytics">): string {
  switch (granularity) {
    case "day": {
      // "05 Mar 2026" -> "5 Mar": the day-and-month form, in the genitive where the language needs it.
      const [day, month] = fmt.date(key).split(" ");
      return `${Number(day)} ${month}`;
    }
    case "week":
      return t("weekShort", { week: key.split("-W")[1] ?? key });
    case "month": {
      const [year, month] = key.split("-").map(Number);
      return `${fmt.monthName(month, "short")} ${String(year).slice(2)}`;
    }
    case "quarter": {
      const [year, quarter] = key.split("-Q");
      return t("quarterShort", { quarter, year: year.slice(2) });
    }
    default:
      return key;
  }
}

/** Series and category labels: the two synthetic keys are translated, real labels (category names, accounts) are kept. */
export function seriesLabel(key: string, label: string, t: Translator<"analytics">): string {
  if (key === UNCATEGORIZED_KEY) return t("uncategorised");
  if (key === OTHER_KEY) return t("other");
  return label;
}
