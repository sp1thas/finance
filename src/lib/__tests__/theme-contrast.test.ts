import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * WCAG 2.x contrast for the theme tokens in src/app/globals.css: the dark
 * theme (@theme), the light theme ([data-theme="light"] and its
 * prefers-color-scheme twin) and the print sheet.
 */

const css = readFileSync(join(__dirname, "..", "..", "app", "globals.css"), "utf8");

function block(selector: string): string {
  const start = css.indexOf(selector);
  if (start < 0) throw new Error(`no ${selector} block in globals.css`);
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  return css.slice(open + 1, close);
}

function tokens(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const match of body.matchAll(/--color-([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[match[1]] = match[2].toLowerCase();
  return out;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((index) => {
    const channel = parseInt(hex.slice(index, index + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground: string, background: string): number {
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

const dark = tokens(block("@theme"));
const light = tokens(block(':root[data-theme="light"]'));
const systemLight = tokens(block(":root:not([data-theme])"));
const print = { ...light, ...tokens(block(".print-sheet")) };

/** Body text: at least 4.5:1 (WCAG AA). */
const BODY_PAIRS: [string, string][] = [
  ["ink", "canvas"],
  ["ink", "panel"],
  ["ink", "panel2"],
  ["muted", "canvas"],
  ["muted", "panel"],
  ["muted", "panel2"],
  ["accent", "panel"],
  ["accent", "canvas"],
  ["warn", "panel"],
  ["danger", "panel"],
  ["info", "panel"],
  ["accent", "accent-dim"],
  ["warn", "warn-dim"],
  ["danger", "danger-dim"],
  ["info", "info-dim"],
  ["on-accent", "accent"],
  ["on-accent", "accent-hover"],
];

/**
 * Faint is for incidental captions and placeholders. The dark theme keeps its
 * original value, which reaches 3:1 (the WCAG minimum for large text and UI);
 * the light theme meets 4.5:1.
 */
const FAINT_PAIRS: [string, string][] = [
  ["faint", "canvas"],
  ["faint", "panel"],
  ["faint", "panel2"],
];

describe("theme contrast", () => {
  it("parses every token in both themes", () => {
    expect(Object.keys(dark).length).toBeGreaterThanOrEqual(20);
    expect(Object.keys(light).sort()).toEqual(Object.keys(dark).sort());
  });

  it("keeps the system-light block identical to the explicit light theme", () => {
    expect(systemLight).toEqual(light);
  });

  it("computes WCAG ratios", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#777777")).toBeCloseTo(1, 5);
  });

  for (const [name, theme] of [
    ["dark", dark],
    ["light", light],
  ] as const) {
    it.each(BODY_PAIRS)(`${name}: %s on %s is at least 4.5:1`, (foreground, background) => {
      expect(contrast(theme[foreground], theme[background])).toBeGreaterThanOrEqual(4.5);
    });
  }

  it.each(FAINT_PAIRS)("faint text: %s on %s", (foreground, background) => {
    expect(contrast(dark[foreground], dark[background])).toBeGreaterThanOrEqual(3);
    expect(contrast(light[foreground], light[background])).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ["ink", "canvas"],
    ["muted", "panel"],
    ["muted", "panel2"],
    ["danger", "panel"],
    ["warn", "panel"],
    ["accent", "panel"],
  ])("print sheet: %s on %s is at least 4.5:1 and light", (foreground, background) => {
    expect(contrast(print[foreground], print[background])).toBeGreaterThanOrEqual(4.5);
    expect(luminance(print.canvas)).toBeGreaterThan(0.9);
  });
});
