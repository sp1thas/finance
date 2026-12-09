import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The README carries the comparison table and the screenshots. The table is mirrored in
 * docs/comparison.md (published on the docs site), and every competitor claim cites a source.
 */

const ROOT = join(__dirname, "..", "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const readme = read("README.md");
const comparison = read("docs/comparison.md");

function comparisonBlock(text: string): string {
  const start = text.indexOf("<!-- comparison:start -->");
  const end = text.indexOf("<!-- comparison:end -->");
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return text.slice(start, end);
}

function sizeOf(dir: string): number {
  return readdirSync(dir, { withFileTypes: true }).reduce((total, entry) => {
    const path = join(dir, entry.name);
    return total + (entry.isDirectory() ? sizeOf(path) : statSync(path).size);
  }, 0);
}

describe("README comparison", () => {
  const block = comparisonBlock(readme);

  it("is the same table as docs/comparison.md", () => {
    expect(block).toBe(comparisonBlock(comparison));
  });

  it("defines every cited source as an https link", () => {
    const definitions = new Map(
      [...block.matchAll(/^\[([AFYM]\d+)\]: (\S+)$/gm)].map((match) => [match[1], match[2]]),
    );
    expect(definitions.size).toBeGreaterThan(10);
    for (const url of definitions.values()) expect(url).toMatch(/^https:\/\//);

    const table = block.split("\n").filter((line) => line.startsWith("|"));
    const cited = new Set(table.flatMap((line) => [...line.matchAll(/\[([AFYM]\d+)\]/g)].map((match) => match[1])));
    for (const label of cited) expect(definitions.has(label), label).toBe(true);
  });

  it("gives every competitor cell a source or says it is not verified", () => {
    const rows = block.split("\n").filter((line) => line.startsWith("| **"));
    expect(rows.length).toBeGreaterThanOrEqual(11);
    for (const row of rows) {
      const cells = row.split("|").slice(1, -1).map((cell) => cell.trim());
      // [feature, Pennyloom, Actual, Firefly, YNAB, Monarch]
      expect(cells).toHaveLength(6);
      for (const cell of cells.slice(2)) {
        expect(/\[[AFYM]\d+\]/.test(cell) || /not verified/i.test(cell), `${cells[0]}: ${cell}`).toBe(true);
      }
    }
  });

  it("records the access date", () => {
    expect(block).toContain("2026-12-09");
  });
});

describe("README media", () => {
  it("references only files that exist under docs/assets", () => {
    const paths = [...readme.matchAll(/\]\((docs\/assets\/[^)\s]+)\)/g)].map((match) => match[1]);
    expect(paths.length).toBeGreaterThanOrEqual(5);
    for (const path of paths) expect(existsSync(join(ROOT, path)), path).toBe(true);
  });

  it("keeps the screenshots under 2 MB and the GIF under 3 MB", () => {
    expect(sizeOf(join(ROOT, "docs/assets/screenshots"))).toBeLessThan(2 * 1024 * 1024);
    const gif = join(ROOT, "docs/assets/main-flow.gif");
    if (existsSync(gif)) expect(statSync(gif).size).toBeLessThan(3 * 1024 * 1024);
  });

  it("keeps the demo teaser under 3 MB and the demo video small enough to stay in git", () => {
    expect(readme).toContain("docs/assets/demo.mp4");
    expect(statSync(join(ROOT, "docs/assets/demo-teaser.gif")).size).toBeLessThan(3 * 1024 * 1024);
    expect(statSync(join(ROOT, "docs/assets/demo.mp4")).size).toBeLessThan(10 * 1024 * 1024);
  });
});
