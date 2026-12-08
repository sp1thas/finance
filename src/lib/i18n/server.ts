import { cache } from "react";
import { cookies } from "next/headers";
import { getSettings } from "@/lib/settings";
import {
  DEFAULT_LOCALE,
  DEFAULT_THEME,
  LOCALE_COOKIE,
  THEME_COOKIE,
  isLocale,
  isTheme,
  type Locale,
  type Theme,
} from "./config";
import type { Namespace } from "./messages/en";
import { createFormatter, createTranslator } from "./translate";

/**
 * Server-side locale and theme for one request. The cookie is read first (set
 * by Settings, so the server renders the chosen language with no flash); a
 * browser without it falls back to the value saved in the settings table, then
 * to English.
 */

function stored(): { locale?: Locale; theme?: Theme } {
  try {
    const settings = getSettings();
    return { locale: settings.locale, theme: settings.theme };
  } catch {
    return {};
  }
}

export const getLocale = cache(async (): Promise<Locale> => {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(value)) return value;
  return stored().locale ?? DEFAULT_LOCALE;
});

export const getTheme = cache(async (): Promise<Theme> => {
  const value = (await cookies()).get(THEME_COOKIE)?.value;
  if (isTheme(value)) return value;
  return stored().theme ?? DEFAULT_THEME;
});

/** `const t = await getT("rules")` in a server component, then `t("title")`. */
export async function getT<N extends Namespace>(namespace: N) {
  return createTranslator(await getLocale(), namespace);
}

/** format.ts bound to the request's locale: `fmt.money(cents)`, `fmt.date(iso)`. */
export async function getFormat() {
  return createFormatter(await getLocale());
}
