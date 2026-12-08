import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isValidElement } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { jsonRequest, readBody, useTempHome } from "./helpers";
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
import { LOCALES, isLocale, isTheme } from "@/lib/i18n/config";
import { el } from "@/lib/i18n/messages/el";
import { en } from "@/lib/i18n/messages/en";
import { createFormatter, createTranslator, interpolate, interpolateRich } from "@/lib/i18n/translate";

const cookieJar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined),
  }),
}));

describe("translator", () => {
  it("looks up a key, fills placeholders and falls back to English", () => {
    const t = createTranslator("el", "nav");
    expect(t("overview")).toBe("Επισκόπηση");
    expect(t("exposure", { host: "nas.local" })).toContain("nas.local");
    expect(createTranslator("en", "nav")("overview")).toBe("Overview");
    expect(t.locale).toBe("el");
    expect(t.has("overview")).toBe(true);
    expect(t.has("nope")).toBe(false);
    // An unknown key shows the namespace and key, never crashes.
    expect((t as (key: string) => string)("missing.key")).toBe("nav.missing.key");
  });

  it("chooses plural forms with Intl.PluralRules", () => {
    const en = createTranslator("en", "common");
    const gr = createTranslator("el", "common");
    expect(en("transactionCount", { count: 1 })).toBe("1 transaction");
    expect(en("transactionCount", { count: 3 })).toBe("3 transactions");
    expect(gr("transactionCount", { count: 1 })).toBe("1 συναλλαγή");
    expect(gr("transactionCount", { count: 0 })).toBe("0 συναλλαγές");
    expect(en.has("transactionCount")).toBe(true);
  });

  it("interpolates text and React nodes", () => {
    expect(interpolate("{a} and {b}", { a: 1 })).toBe("1 and {b}");
    expect(interpolate("plain")).toBe("plain");
    expect(interpolateRich("x {n} y {node}", { n: 2, node: { tag: true } })).toEqual(["x ", "2", " y ", { tag: true }]);
    expect(interpolateRich("{missing}!", {})).toEqual(["{missing}", "!"]);
    const parts = createTranslator("en", "nav").rich("exposure", { host: { type: "span" } as never }) as unknown[];
    expect(parts.length).toBe(3);
    expect(isValidElement(parts[1])).toBe(true);
  });
});

describe("format", () => {
  it("keeps the English output stable", () => {
    expect(money(123456)).toBe("€1,234.56");
    expect(money(-5)).toBe("−€0.05");
    expect(money(100, "CHF")).toBe("CHF 1.00");
    expect(moneyRounded(123456)).toBe("€1,235.00");
    expect(displayDate("2026-03-05")).toBe("05 Mar 2026");
    expect(monthLabel("2026-09")).toBe("Sep 2026");
    expect(percent(0.3)).toBe("30%");
    expect(percent(null)).toBe("—");
    expect(displayDate(null)).toBe("—");
    expect(displayDate("garbage")).toBe("garbage");
  });

  it("formats Greek with comma decimals, dot grouping and the symbol after", () => {
    expect(money(123456, "EUR", "el")).toBe("1.234,56 €");
    expect(money(-123456789, "EUR", "el")).toBe("−1.234.567,89 €");
    expect(money(100, "CHF", "el")).toBe("1,00 CHF");
    expect(displayDate("2026-05-05", "el")).toBe("05 Μαΐ 2026");
    expect(monthLabel("2026-05", "el")).toBe("Μάι 2026");
    expect(monthName(3, "el")).toBe("Μάρτιος");
    expect(monthName(12, "en", "short")).toBe("Dec");
    expect(number(1234.5, "el", 1)).toBe("1.234,5");
    expect(number(-1234, "en")).toBe("−1,234");
    expect(number(-0.001, "en", 2)).toBe("0.00");
    expect(percent(0.305, "el")).toBe("31%");
  });

  it("formats timestamps in local time", () => {
    const iso = new Date(2026, 2, 5, 14, 7).toISOString();
    expect(displayDateTime(iso)).toBe("05 Mar 2026, 14:07");
    expect(displayDateTime(iso, "el")).toBe("05 Μαρ 2026, 14:07");
    expect(displayDateTime(null)).toBe("—");
    expect(displayDateTime("nope")).toBe("nope");
  });

  it("binds every helper to a locale", () => {
    const fmt = createFormatter("el");
    expect(fmt.money(100)).toBe("1,00 €");
    expect(fmt.moneyRounded(150)).toBe("2,00 €");
    expect(fmt.date("2026-01-02")).toBe("02 Ιαν 2026");
    expect(fmt.month("2026-01")).toBe("Ιαν 2026");
    expect(fmt.monthName(1, "short")).toBe("Ιαν");
    expect(fmt.percent(0.5)).toBe("50%");
    expect(fmt.number(1000)).toBe("1.000");
    expect(fmt.dateTime(null)).toBe("—");
  });
});

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

describe("dictionaries", () => {
  it("has a Greek translation for every English key", () => {
    const missing: string[] = [];
    for (const [namespace, entries] of Object.entries(en)) {
      const greek = el[namespace as keyof typeof el] as Record<string, string | undefined>;
      for (const key of Object.keys(entries)) if (!greek[key]) missing.push(`${namespace}.${key}`);
    }
    expect(missing).toEqual([]);
  });

  it("uses the same placeholders in both languages", () => {
    const mismatched: string[] = [];
    for (const [namespace, entries] of Object.entries(en)) {
      const greek = el[namespace as keyof typeof el] as Record<string, string | undefined>;
      for (const [key, english] of Object.entries(entries as Record<string, string>)) {
        const translated = greek[key];
        if (!translated) continue;
        // A singular may spell out "one" instead of showing {count}.
        const expected = placeholders(english).filter((name) => !(key.endsWith("_one") && name === "count"));
        const actual = placeholders(translated).filter((name) => !(key.endsWith("_one") && name === "count"));
        if (expected.join() !== actual.join()) mismatched.push(`${namespace}.${key}`);
      }
    }
    expect(mismatched).toEqual([]);
  });

  it("registers every namespace file", () => {
    for (const locale of LOCALES) {
      const files = readdirSync(join(__dirname, "..", "i18n", "messages", locale))
        .filter((name) => name !== "index.ts")
        .map((name) => name.replace(/\.ts$/, ""))
        .sort();
      expect(files).toEqual(Object.keys(en).sort());
    }
  });

  it("contains no forbidden words", () => {
    const text = JSON.stringify({ en, el }).toLowerCase();
    // Base64 so the repository itself never contains the words.
    const forbidden = ["c29maWE=", "z4POv8+G", "z4DOsc69zrHOsw==", "cHJpY2VodWJibGU=", "ZGVlbA==", "Y29kZWJlcmc=", "bmVzcHJlc3Nv"];
    for (const word of forbidden.map((encoded) => Buffer.from(encoded, "base64").toString("utf8"))) {
      expect(text.includes(word), word).toBe(false);
    }
  });
});

describe("server locale and theme", () => {
  useTempHome("i18n");
  let server: typeof import("@/lib/i18n/server");
  let route: typeof import("@/app/api/settings/route");

  beforeAll(async () => {
    server = await import("@/lib/i18n/server");
    route = await import("@/app/api/settings/route");
  });

  beforeEach(() => cookieJar.clear());

  it("defaults to English and the system theme", async () => {
    expect(await server.getLocale()).toBe("en");
    expect(await server.getTheme()).toBe("system");
    expect((await server.getT("nav"))("overview")).toBe("Overview");
    expect((await server.getFormat()).money(100)).toBe("€1.00");
  });

  it("reads the cookie first, then the settings table", async () => {
    cookieJar.set("pennyloom-locale", "el");
    cookieJar.set("pennyloom-theme", "light");
    expect(await server.getLocale()).toBe("el");
    expect(await server.getTheme()).toBe("light");

    cookieJar.set("pennyloom-locale", "xx");
    cookieJar.set("pennyloom-theme", "neon");
    expect(await server.getLocale()).toBe("en");
    expect(await server.getTheme()).toBe("system");
  });

  it("saves the choice through Settings and mirrors it in cookies", async () => {
    const response = await route.PATCH(jsonRequest("PATCH", "/api/settings", { locale: "el", theme: "dark" }));
    expect(response.status).toBe(200);
    const body = await readBody<{ settings: { locale: string; theme: string } }>(response);
    expect(body.settings).toMatchObject({ locale: "el", theme: "dark" });
    const setCookie = response.headers.getSetCookie().join("\n");
    expect(setCookie).toMatch(/pennyloom-locale=el;.*Path=\//);
    expect(setCookie).toMatch(/pennyloom-theme=dark;/);
    expect(setCookie).toMatch(/SameSite=lax/i);

    // A browser without the cookie gets the saved values from the table.
    expect(await server.getLocale()).toBe("el");
    expect(await server.getTheme()).toBe("dark");

    const rejected = await route.PATCH(jsonRequest("PATCH", "/api/settings", { locale: "fr" }));
    expect(rejected.status).toBe(422);
    const untouched = await route.PATCH(jsonRequest("PATCH", "/api/settings", { reviewBatchSize: 20 }));
    expect(untouched.headers.getSetCookie()).toEqual([]);
  });

  it("validates locale and theme values", () => {
    expect(isLocale("el")).toBe(true);
    expect(isLocale("de")).toBe(false);
    expect(isTheme("light")).toBe(true);
    expect(isTheme(3)).toBe(false);
  });
});

describe("tax copy", () => {
  it("is folded into the dictionaries", () => {
    const source = readFileSync(join(__dirname, "..", "tax", "copy.ts"), "utf8");
    expect(source).not.toMatch(/REASON_LABELS|export const COPY/);
  });
});
