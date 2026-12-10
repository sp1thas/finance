import { describe, expect, it } from "vitest";
import { applyParserSpec } from "@/lib/parser/apply";
import { guessSpec } from "@/lib/parser/guess";
import { guessDateFormat, parseAmountValue, parseDateValue } from "@/lib/parser/values";
import { fingerprint, similarityKey } from "@/lib/dedup";
import { matcherMatches, testMatcher } from "@/lib/rules/engine";
import { vendorToken } from "@/lib/parser/normalize";
import { z } from "zod";
import { parserSpecSchema } from "@/lib/parser/spec";
import { ruleMatcherSchema } from "@/lib/rules/engine";

const EUROBANK = `ΗΜ/ΝΙΑ ΚΙΝΗΣΗΣ;ΗΜ/ΝΙΑ ΑΞΙΑΣ;ΠΕΡΙΓΡΑΦΗ;ΠΟΣΟ;ΥΠΟΛΟΙΠΟ
02/09/2025;02/09/2025;ΑΓΟΡΑ ΜΕ ΚΑΡΤΑ AB VASILOPOULOS;-45,20;1.234,56
03/09/2025;03/09/2025;ΜΙΣΘΩΜΑ ΣΕΠΤΕΜΒΡΙΟΥ;-650,00;584,56
25/09/2025;25/09/2025;ACME PAYROLL;2.100,00;2.684,56
ΣΥΝΟΛΟ;;;;`;

const REVOLUT = `Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance
CARD_PAYMENT,Current,2025-09-02 10:22:11,2025-09-02 10:22:15,Wolt,-12.50,0.00,EUR,COMPLETED,120.00
TRANSFER,Current,2025-09-03 08:00:00,2025-09-03 08:00:02,Salary,2100.00,0.00,EUR,COMPLETED,2220.00
CARD_PAYMENT,Current,2025-09-04 19:00:00,2025-09-04 19:00:01,Revolut fee,-1.00,0.50,EUR,REVERTED,2219.00`;

describe("values", () => {
  it("parses european amounts", () => {
    expect(parseAmountValue("-45,20", { decimal: "comma", thousands: "dot" })).toBe(-4520);
    expect(parseAmountValue("1.234,56", { decimal: "comma", thousands: "dot" })).toBe(123456);
    expect(parseAmountValue("(1,234.56)", { decimal: "dot", thousands: "comma" })).toBe(-123456);
    expect(parseAmountValue("€ 12,34", { decimal: "comma", thousands: "none" })).toBe(1234);
    expect(parseAmountValue("12,34-", { decimal: "comma", thousands: "none" })).toBe(-1234);
    expect(parseAmountValue("", { decimal: "dot", thousands: "none" })).toBeNull();
  });

  it("parses bank dates", () => {
    expect(parseDateValue("02/09/2025", "DD/MM/YYYY")).toBe("2025-09-02");
    expect(parseDateValue("2025-09-02 10:22:11", "YYYY-MM-DD")).toBe("2025-09-02");
    expect(parseDateValue("31/02/2025", "DD/MM/YYYY")).toBeNull();
    expect(parseDateValue("09/02/2025", "MM/DD/YYYY")).toBe("2025-09-02");
  });

  it("parses two-digit years with DD.MM.YY and DD/MM/YY, pivoting at 70", () => {
    expect(parseDateValue("02.01.26", "DD.MM.YY")).toBe("2026-01-02");
    expect(parseDateValue("31.12.99", "DD.MM.YY")).toBe("1999-12-31");
    expect(parseDateValue("01.01.69", "DD.MM.YY")).toBe("2069-01-01");
    expect(parseDateValue("01.01.70", "DD.MM.YY")).toBe("1970-01-01");
    expect(parseDateValue("2.1.26", "DD.MM.YY")).toBe("2026-01-02");
    expect(parseDateValue("02.01.26.", "DD.MM.YY")).toBe("2026-01-02");
    expect(parseDateValue("29.02.25", "DD.MM.YY")).toBeNull();
    expect(parseDateValue("02/01/26", "DD/MM/YY")).toBe("2026-01-02");
    expect(parseDateValue("02/01/26", "DD.MM.YY")).toBeNull();
  });

  it("rejects a year with the wrong number of digits for the format", () => {
    expect(parseDateValue("02.01.26", "DD.MM.YYYY")).toBeNull();
    expect(parseDateValue("02/01/26", "DD/MM/YYYY")).toBeNull();
    expect(parseDateValue("02-01-26", "DD-MM-YYYY")).toBeNull();
    expect(parseDateValue("01/02/26", "MM/DD/YYYY")).toBeNull();
    expect(parseDateValue("26/01/02", "YYYY/MM/DD")).toBeNull();
    expect(parseDateValue("02.01.026", "DD.MM.YYYY")).toBeNull();
    expect(parseDateValue("02.01.2026", "DD.MM.YY")).toBeNull();
    expect(parseDateValue("02/01/2026", "DD/MM/YY")).toBeNull();
    expect(parseDateValue("02.01.2026", "DD.MM.YYYY")).toBe("2026-01-02");
  });

  it("guesses the date format from samples", () => {
    expect(guessDateFormat(["02.01.26", "31.12.25"])).toBe("DD.MM.YY");
    expect(guessDateFormat(["02/01/26"])).toBe("DD/MM/YY");
    expect(guessDateFormat(["02.01.2026"])).toBe("DD.MM.YYYY");
    expect(guessDateFormat(["31/01/2026"])).toBe("DD/MM/YYYY");
    expect(guessDateFormat(["02-01-2026"])).toBe("DD-MM-YYYY");
    expect(guessDateFormat(["01/31/2026"])).toBe("MM/DD/YYYY");
    expect(guessDateFormat(["2026/01/31"])).toBe("YYYY/MM/DD");
    expect(guessDateFormat(["2026-01-31 10:00"])).toBe("YYYY-MM-DD");
    expect(guessDateFormat(["not a date"])).toBe("YYYY-MM-DD");
  });

  it("accepts DD.MM.YY in a parser spec and imports with it", () => {
    const csv = "Date;Description;Amount\n02.01.26;BAECKEREI MUSTER;-3,20\n31.12.25;GEHALT BEISPIEL GMBH;2100,00\n";
    const guess = guessSpec(csv);
    expect(guess.spec.dateFormat).toBe("DD.MM.YY");
    expect(parserSpecSchema.safeParse(guess.spec).success).toBe(true);
    const parsed = applyParserSpec(csv, guess.spec);
    expect(parsed.transactions.map((txn) => txn.postedAt)).toEqual(["2026-01-02", "2025-12-31"]);
  });
});

describe("guessSpec", () => {
  it("reads a semicolon CSV with a Greek header", () => {
    const guess = guessSpec(EUROBANK);
    expect(guess.spec.delimiter).toBe(";");
    expect(guess.spec.columns.date).toBe("ΗΜ/ΝΙΑ ΚΙΝΗΣΗΣ");
    expect(guess.spec.columns.amount).toBe("ΠΟΣΟ");
    expect(guess.spec.columns.description).toBe("ΠΕΡΙΓΡΑΦΗ");
    expect(guess.spec.dateFormat).toBe("DD/MM/YYYY");
    expect(guess.spec.decimalFormat).toBe("comma");
    expect(guess.spec.thousandsSeparator).toBe("dot");
  });

  it("reads a Revolut export", () => {
    const guess = guessSpec(REVOLUT);
    expect(guess.spec.delimiter).toBe(",");
    expect(guess.spec.columns.date).toBe("Started Date");
    expect(guess.spec.columns.valueDate).toBe("Completed Date");
    expect(guess.spec.columns.status).toBe("State");
    expect(guess.spec.columns.fee).toBe("Fee");
    expect(guess.spec.dateFormat).toBe("YYYY-MM-DD");
  });
});

describe("applyParserSpec", () => {
  it("produces one row per transaction and drops the footer", () => {
    const { spec } = guessSpec(EUROBANK);
    const result = applyParserSpec(EUROBANK, spec);
    expect(result.transactions).toHaveLength(3);
    expect(result.transactions[0].postedAt).toBe("2025-09-02");
    expect(result.transactions[0].amountCents).toBe(-4520);
    expect(result.transactions[2].amountCents).toBe(210000);
  });

  it("subtracts fees and honours the status filter", () => {
    const { spec } = guessSpec(REVOLUT);
    const filtered = { ...spec, statusFilter: { keep: ["COMPLETED"] } };
    const result = applyParserSpec(REVOLUT, filtered);
    expect(result.transactions).toHaveLength(2);
    expect(result.transactions[0].amountCents).toBe(-1250);
    expect(result.transactions[1].amountCents).toBe(210000);
  });

  it("reports a missing column instead of inventing rows", () => {
    const { spec } = guessSpec(EUROBANK);
    const broken = { ...spec, columns: { ...spec.columns, amount: "NotThere" } };
    const result = applyParserSpec(EUROBANK, broken);
    expect(result.transactions).toHaveLength(0);
    expect(result.anomalies[0].kind).toBe("missing-column");
  });
});

describe("dedup", () => {
  it("is stable across whitespace and accents", () => {
    const a = fingerprint("acc", "2025-09-02", -4520, "ΑΓΟΡΑ  ΜΕ ΚΑΡΤΑ");
    const b = fingerprint("acc", "2025-09-02", -4520, "αγορα με καρτα");
    expect(a).toBe(b);
  });

  it("separates same-day same-amount different merchants", () => {
    const a = similarityKey("acc", "2025-09-02", -300);
    const b = similarityKey("acc", "2025-09-02", -300);
    expect(a).toBe(b);
    expect(fingerprint("acc", "2025-09-02", -300, "Coffee Land")).not.toBe(
      fingerprint("acc", "2025-09-02", -300, "Wolt"),
    );
  });
});

describe("rule engine", () => {  const target = {
    description: "ΑΓΟΡΑ ΜΕ ΚΑΡΤΑ WOLT ATHENS",
    counterparty: "WOLT",
    vendor: vendorToken("WOLT ATHENS"),
    accountId: "acc",
    amountCents: -1550,
    categoryPath: "Expenses:Restaurants:Food-serving:Restaurants-cafes:Takeaway",
  };

  it("matches vendor contains, case-insensitively", () => {
    expect(matcherMatches({ all: [{ field: "vendor", op: "contains", value: "wolt" }], any: [] }, target)).toBe(
      true,
    );
  });

  it("respects amount ranges", () => {
    const matcher = {
      all: [
        { field: "vendor" as const, op: "contains" as const, value: "wolt" },
        { field: "amount" as const, op: "between" as const, value: 10, value2: 20 },
      ],
      any: [],
    };
    expect(matcherMatches(matcher, target)).toBe(true);
    expect(matcherMatches({ ...matcher, all: [{ ...matcher.all[1], value2: 15 }] }, target)).toBe(false);
  });

  it("surfaces conflicts against history", () => {
    const conflict = { ...target, id: "t2", categoryPath: "Expenses:Food:Food:Ready-made-food:Supermarket" };
    const report = testMatcher(
      { all: [{ field: "vendor", op: "contains", value: "wolt" }], any: [] },
      [target, conflict],
      "Expenses:Restaurants:Food-serving:Restaurants-cafes:Takeaway",
    );
    expect(report.matched).toBe(2);
    expect(report.conflicts).toBe(1);
  });
});

describe("model output schemas", () => {
  it("can be described as JSON Schema for structured output", () => {
    expect(() =>
      z.toJSONSchema(parserSpecSchema, { io: "output", unrepresentable: "any" }),
    ).not.toThrow();
    expect(() =>
      z.toJSONSchema(ruleMatcherSchema, { io: "output", unrepresentable: "any" }),
    ).not.toThrow();
  });
});
