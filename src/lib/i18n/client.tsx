"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { DEFAULT_LOCALE, type Locale } from "./config";
import type { Namespace } from "./messages/en";
import { createFormatter, createTranslator } from "./translate";

/**
 * Client side of the i18n scaffold. The root layout passes the locale it
 * resolved on the server, so client components render the same language in
 * SSR and after hydration. Only the locale code crosses the boundary; the
 * dictionaries are imported here.
 */

const LocaleContext = createContext<Locale>(DEFAULT_LOCALE);

export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export function useLocale(): Locale {
  return useContext(LocaleContext);
}

/** `const t = useT("review")` in a client component, then `t("title")`. */
export function useT<N extends Namespace>(namespace: N) {
  const locale = useLocale();
  return useMemo(() => createTranslator(locale, namespace), [locale, namespace]);
}

/** format.ts bound to the current locale. */
export function useFormat() {
  const locale = useLocale();
  return useMemo(() => createFormatter(locale), [locale]);
}
