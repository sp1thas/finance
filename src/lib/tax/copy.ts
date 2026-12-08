import type { Locale } from "@/lib/i18n/config";
import { createFormatter, createTranslator } from "@/lib/i18n/translate";
import type { TimeLeft } from "./espending";

/**
 * The e-spending tracker's copy lives in the `espending` dictionary
 * (src/lib/i18n/messages/{en,el}/espending.ts). This helper builds the
 * shortfall badge text from it.
 */
export function shortfallAlert(
  shortfallCents: number,
  time: TimeLeft,
  year: number,
  currency = "EUR",
  locale: Locale = "en",
): string {
  const t = createTranslator(locale, "espending");
  const amount = createFormatter(locale).money(shortfallCents, currency);
  if (time.closed) return t("shortClosed", { amount, year });
  if (time.weeksLeft >= 1) return t("shortWeeks", { amount, count: time.weeksLeft });
  return t("shortDays", { amount, count: time.daysLeft });
}
