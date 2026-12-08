"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader, Field, Select } from "@/components/ui/primitives";
import { ApiError, patchJson } from "@/lib/client";
import { LOCALES, LOCALE_NAMES, THEMES, type Locale, type Theme } from "@/lib/i18n/config";
import { useT } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n/translate";

const THEME_LABELS: Record<Theme, MessageKey<"settings">> = {
  system: "theme.system",
  light: "theme.light",
  dark: "theme.dark",
};

/** Applies a theme to the open page at once; the server renders it from the cookie on the next request. */
function applyTheme(theme: Theme) {
  const root = document.documentElement;
  if (theme === "system") delete root.dataset.theme;
  else root.dataset.theme = theme;
}

export function AppearanceCard({ locale, theme }: { locale: Locale; theme: Theme }) {
  const router = useRouter();
  const t = useT("settings");
  const [current, setCurrent] = useState({ locale, theme });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (patch: { locale?: Locale; theme?: Theme }) => {
    const previous = current;
    setCurrent({ ...current, ...patch });
    if (patch.theme) applyTheme(patch.theme);
    setBusy(true);
    setError(null);
    try {
      await patchJson("/api/settings", patch);
      // Re-render the server components in the new language; the cookie is already set.
      router.refresh();
    } catch (caught) {
      setCurrent(previous);
      applyTheme(previous.theme);
      setError(caught instanceof ApiError ? caught.message : t("saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader title={t("appearanceTitle")} description={t("appearanceDescription")} />
      <CardBody className="space-y-3">
        {error ? <p className="text-[12px] text-danger">{error}</p> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("language")} hint={t("languageHint")}>
            <Select
              value={current.locale}
              disabled={busy}
              onChange={(event) => void save({ locale: event.target.value as Locale })}
            >
              {LOCALES.map((value) => (
                <option key={value} value={value} lang={value}>
                  {LOCALE_NAMES[value]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("theme")} hint={t("themeHint")}>
            <Select
              value={current.theme}
              disabled={busy}
              onChange={(event) => void save({ theme: event.target.value as Theme })}
            >
              {THEMES.map((value) => (
                <option key={value} value={value}>
                  {t(THEME_LABELS[value])}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </CardBody>
    </Card>
  );
}
