import { Fragment, createElement, type ReactNode } from "react";
import { INTL_LOCALE, type Locale } from "./config";
import { el } from "./messages/el";
import { en, type Messages, type Namespace } from "./messages/en";
import {
  displayDate,
  displayDateTime,
  money,
  moneyRounded,
  monthLabel,
  monthName,
  number,
  percent,
} from "@/lib/format";

/**
 * The translator: one flat dictionary per namespace, English as the source of
 * truth and the fallback. Values are plain strings, so a locale code is all
 * that crosses from server to client.
 *
 * - `{name}` placeholders are filled from `vars`.
 * - Plurals: keys `foo_one` and `foo_other` (plus `_few`, `_many` where a
 *   language needs them) are looked up as `t("foo", { count })`, chosen with
 *   Intl.PluralRules for the locale.
 * - A key missing from Greek falls back to English, then to the key itself.
 */

type Vars = Record<string, string | number>;

type PluralSuffix = "zero" | "one" | "two" | "few" | "many" | "other";
type PluralBase<K> = K extends `${infer B}_${PluralSuffix}` ? B : never;
type PlainKey<K> = K extends `${string}_${PluralSuffix}` ? never : K;

export type MessageKey<N extends Namespace> =
  | PlainKey<keyof Messages[N] & string>
  | PluralBase<keyof Messages[N] & string>;

export type Translator<N extends Namespace> = {
  (key: MessageKey<N>, vars?: Vars): string;
  /**
   * Same lookup, but placeholders may be React nodes (links, <strong>, <code>):
   * returns the text split into an array to render as children.
   */
  rich(key: MessageKey<N>, vars: Record<string, ReactNode>): ReactNode;
  /** Whether the key exists (in this locale or the English fallback). */
  has(key: string): boolean;
  locale: Locale;
};

const DICTIONARIES: Record<Locale, Partial<Record<Namespace, Partial<Record<string, string>>>>> = {
  en: en as unknown as Record<Namespace, Record<string, string>>,
  el: el as Partial<Record<Namespace, Partial<Record<string, string>>>>,
};

const pluralRules = new Map<Locale, Intl.PluralRules>();
function pluralCategory(locale: Locale, count: number): PluralSuffix {
  let rules = pluralRules.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(INTL_LOCALE[locale]);
    pluralRules.set(locale, rules);
  }
  return rules.select(count) as PluralSuffix;
}

function raw(locale: Locale, namespace: Namespace, key: string): string | undefined {
  return DICTIONARIES[locale][namespace]?.[key] ?? (locale === "en" ? undefined : DICTIONARIES.en[namespace]?.[key]);
}

function lookup(locale: Locale, namespace: Namespace, key: string, vars?: Record<string, unknown>): string {
  const count = vars?.count;
  if (typeof count === "number") {
    const plural =
      raw(locale, namespace, `${key}_${pluralCategory(locale, count)}`) ?? raw(locale, namespace, `${key}_other`);
    if (plural !== undefined) return plural;
  }
  return raw(locale, namespace, key) ?? `${namespace}.${key}`;
}

const PLACEHOLDER = /\{(\w+)\}/g;

export function interpolate(template: string, vars?: Vars): string {
  if (!vars) return template;
  return template.replace(PLACEHOLDER, (match, name: string) =>
    vars[name] === undefined ? match : String(vars[name]),
  );
}

export function interpolateRich<T>(template: string, vars: Record<string, string | number | T>): Array<string | T> {
  const parts: Array<string | T> = [];
  let last = 0;
  for (const match of template.matchAll(PLACEHOLDER)) {
    const index = match.index ?? 0;
    if (index > last) parts.push(template.slice(last, index));
    const value = vars[match[1]];
    if (value === undefined) parts.push(match[0]);
    else parts.push(typeof value === "number" ? String(value) : value);
    last = index + match[0].length;
  }
  if (last < template.length) parts.push(template.slice(last));
  return parts;
}

export function createTranslator<N extends Namespace>(locale: Locale, namespace: N): Translator<N> {
  const t = ((key: string, vars?: Vars) =>
    interpolate(lookup(locale, namespace, key, vars), vars)) as unknown as Translator<N>;
  t.rich = (key: MessageKey<N>, vars: Record<string, ReactNode>) =>
    interpolateRich(lookup(locale, namespace, key, vars), vars).map((part, index) =>
      typeof part === "string" ? part : createElement(Fragment, { key: index }, part),
    );
  t.has = (key: string) =>
    raw(locale, namespace, key) !== undefined || raw(locale, namespace, `${key}_other`) !== undefined;
  t.locale = locale;
  return t;
}

/** The format.ts helpers bound to one locale, for pages and client components alike. */
export function createFormatter(locale: Locale) {
  return {
    locale,
    money: (cents: number, currency?: string) => money(cents, currency, locale),
    moneyRounded: (cents: number, currency?: string) => moneyRounded(cents, currency, locale),
    date: (iso: string | null | undefined) => displayDate(iso, locale),
    dateTime: (iso: string | null | undefined) => displayDateTime(iso, locale),
    month: (iso: string) => monthLabel(iso, locale),
    monthName: (month: number, style?: "short" | "long") => monthName(month, locale, style),
    percent: (value: number | null | undefined) => percent(value, locale),
    number: (value: number, fractionDigits?: number) => number(value, locale, fractionDigits),
  };
}

export type Formatter = ReturnType<typeof createFormatter>;
