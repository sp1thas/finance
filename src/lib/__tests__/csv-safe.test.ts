import Papa from "papaparse";
import { describe, expect, it } from "vitest";
import { neutraliseCell, neutraliseRecord } from "../csv-safe";

describe("csv formula neutralisation", () => {
  it.each([
    ['=HYPERLINK("http://x","y")', `'=HYPERLINK("http://x","y")`],
    ["+cmd|' /C calc'!A0", "'+cmd|' /C calc'!A0"],
    ["-1+1", "'-1+1"],
    ["@SUM(A1:A2)", "'@SUM(A1:A2)"],
    ["\t=1+1", "'\t=1+1"],
    ["\r=1+1", "'\r=1+1"],
  ])("neutralises %j", (input, expected) => {
    expect(neutraliseCell(input)).toBe(expected);
  });

  it("leaves ordinary text alone", () => {
    for (const text of ["", "COFFEE SHOP 12", "Rent - May", "a=b", "x+y"]) {
      expect(neutraliseCell(text)).toBe(text);
    }
  });

  it("keeps numeric columns unchanged but neutralises every text column", () => {
    const out = neutraliseRecord({
      amount: "-12.50",
      confidence: "0.90",
      statement_row: "3",
      description_raw: "=1+1",
      counterparty: "+evil",
      vendor: "@vendor",
      rule_prompt: "-note",
    });
    expect(out.amount).toBe("-12.50");
    expect(out.confidence).toBe("0.90");
    expect(out.statement_row).toBe("3");
    expect(out.description_raw).toBe("'=1+1");
    expect(out.counterparty).toBe("'+evil");
    expect(out.vendor).toBe("'@vendor");
    expect(out.rule_prompt).toBe("'-note");
  });

  it("round-trips through the CSV writer with ordinary descriptions intact", () => {
    const rows = [neutraliseRecord({ amount: "-4.20", description_raw: 'Cafe "Luna", Athens' })];
    const parsed = Papa.parse<Record<string, string>>(Papa.unparse(rows, { newline: "\n" }), { header: true });
    expect(parsed.data[0]).toEqual({ amount: "-4.20", description_raw: 'Cafe "Luna", Athens' });
  });
});
