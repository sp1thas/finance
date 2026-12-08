/**
 * Locale and theme settings shared by the server and the browser. Plain data
 * only: safe to import from client components, route handlers and tests.
 */

export const LOCALES = ["en", "el"] as const;
export type Locale = (typeof LOCALES)[number];

/** English stays the default, so a fresh install and the tests read the same copy. */
export const DEFAULT_LOCALE: Locale = "en";

export const LOCALE_NAMES: Record<Locale, string> = {
  en: "English",
  el: "Ελληνικά",
};

/** BCP 47 tags for Intl and the `lang` attribute: Irish English (euro, day-first dates) and Greek. */
export const INTL_LOCALE: Record<Locale, string> = {
  en: "en-IE",
  el: "el-GR",
};

export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
export const DEFAULT_THEME: Theme = "system";

export const LOCALE_COOKIE = "pennyloom-locale";
export const THEME_COOKIE = "pennyloom-theme";
/** One year: the choice should outlive a browser restart, and the settings table is the backup. */
export const PREFERENCE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

export function isTheme(value: unknown): value is Theme {
  return typeof value === "string" && (THEMES as readonly string[]).includes(value);
}
