"use client";

import { useRouter } from "next/navigation";
import { cn } from "@/lib/cn";
import { LOCALES, LOCALE_COOKIE, LOCALE_NAMES, PREFERENCE_COOKIE_MAX_AGE } from "@/lib/i18n/config";
import { useLocale, useT } from "@/lib/i18n/client";

/**
 * Language links for the signed-out screens (login, setup). Only the cookie
 * is written, nothing on the server; once signed in, Settings also saves the
 * choice in the settings table.
 */
export function LanguageSwitch() {
  const router = useRouter();
  const current = useLocale();
  const t = useT("auth");
  return (
    <nav aria-label={t("language")} className="flex justify-center gap-3 pb-4 text-[12px]">
      {LOCALES.map((locale) => (
        <button
          key={locale}
          type="button"
          lang={locale}
          aria-current={locale === current ? "true" : undefined}
          onClick={() => {
            document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=${PREFERENCE_COOKIE_MAX_AGE}; samesite=lax`;
            router.refresh();
          }}
          className={cn(locale === current ? "font-medium text-ink" : "text-muted hover:text-ink")}
        >
          {LOCALE_NAMES[locale]}
        </button>
      ))}
    </nav>
  );
}
