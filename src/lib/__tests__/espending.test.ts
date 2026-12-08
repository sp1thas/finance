import { describe, expect, it } from "vitest";
import {
  classify,
  isRelevant,
  jointShortfall,
  perWeekNeeded,
  personResult,
  requiredSpending,
  surcharge,
  timeLeft,
  type ESpendingRow,
} from "@/lib/tax/espending";
import { GR_ESPENDING_PARAMS, paramsForYear } from "@/lib/tax/gr-espending-params";
import { shortfallAlert } from "@/lib/tax/copy";

const P = GR_ESPENDING_PARAMS[2026];
const NONE = { excluded: [], included: [] };

let seq = 0;
function row(amountCents: number, categoryPath: string | null, extra: Partial<ESpendingRow> = {}): ESpendingRow {
  seq += 1;
  return {
    id: `t${seq}`,
    postedAt: "2026-03-01",
    amountCents,
    currency: "EUR",
    categoryPath,
    status: "approved",
    transferId: null,
    person: "Demo Person",
    accountType: "checking",
    description: "CARD PAYMENT",
    ...extra,
  };
}

const GROCER = "Expenses:Food:Food:Ready-made-food:Supermarket";
const DOCTOR = "Expenses:Health:Outpatient-care:Medical-services";
const DENTIST = "Expenses:Health:Outpatient-care:Dental-services";
const PHARMACY = "Expenses:Health:Medicines-and-health-products:Medicines";

describe("parameters", () => {
  it("records the sourced values for every supported year", () => {
    for (const year of [2024, 2025, 2026, 2027]) {
      const params = GR_ESPENDING_PARAMS[year];
      expect(params.requiredRateBps).toBe(3000);
      expect(params.requiredCapCents).toBe(2_000_000);
      expect(params.surchargeBps).toBe(2200);
      expect(params.healthDoubleCount).toBe(true);
      expect(params.sources.length).toBeGreaterThan(0);
    }
  });

  it("reuses the latest earlier year, without doubling, when a year is missing", () => {
    const later = paramsForYear(2031);
    expect(later.assumed).toBe(true);
    expect(later.params.taxYear).toBe(2031);
    expect(later.params.requiredRateBps).toBe(3000);
    expect(later.params.healthDoubleCount).toBe(false);
    expect(paramsForYear(2026).assumed).toBe(false);
    expect(paramsForYear(2021).params.requiredCapCents).toBe(2_000_000);
  });
});

describe("required spending and the cap", () => {
  it("is 30% of income", () => {
    expect(requiredSpending(1_500_000, P)).toBe(450_000);
    expect(requiredSpending(0, P)).toBe(0);
    expect(requiredSpending(-5, P)).toBe(0);
  });

  it("caps the required spending itself at 20,000 euros", () => {
    expect(requiredSpending(6_666_600, P)).toBe(1_999_980);
    expect(requiredSpending(6_666_700, P)).toBe(2_000_000);
    expect(requiredSpending(25_000_000, P)).toBe(2_000_000);
  });

  it("charges 22% on the shortfall", () => {
    expect(surcharge(100_000, P)).toBe(22_000);
    expect(surcharge(0, P)).toBe(0);
    expect(surcharge(-100, P)).toBe(0);
  });
});

describe("classification", () => {
  it("counts categorised spending once and qualifying health services twice", () => {
    expect(classify(row(-1000, GROCER), P, NONE)).toMatchObject({ counted: true, multiplier: 1, contributionCents: 1000 });
    expect(classify(row(-6000, DOCTOR), P, NONE)).toMatchObject({ reason: "health-double", multiplier: 2, contributionCents: 12_000 });
    expect(classify(row(-6000, `${DENTIST}:Orthodontist`), P, NONE)).toMatchObject({ multiplier: 2 });
    expect(classify(row(-900, PHARMACY), P, NONE)).toMatchObject({ counted: true, multiplier: 1 });
  });

  it("does not double health spending in a year without doubling", () => {
    const off = { ...P, healthDoubleCount: false };
    expect(classify(row(-6000, DOCTOR), off, NONE)).toMatchObject({ reason: "counted", multiplier: 1, contributionCents: 6000 });
  });

  it("leaves out what the law or the taxonomy excludes", () => {
    const reasons = [
      [row(-80_000, "Expenses:Housing:Actual-rentals:Main-residence"), "excluded-by-law"],
      [row(-900_000, "Expenses:Transport:Purchase-vehicles:Motor-cars"), "excluded-by-law"],
      [row(-10_000, "Expenses:Excluded:Cash"), "cash-tax-loan"],
      [row(-10_000, "Expenses:Non-Consumption:Direct-Taxes"), "cash-tax-loan"],
      [row(-10_000, "Equity:Investment"), "not-spending"],
      [row(-10_000, null), "uncategorised"],
      [row(-10_000, "Expenses:Financial:Insurance:Life-insurance"), "uncertain-category"],
      [row(-10_000, GROCER, { currency: "USD" }), "foreign-currency"],
      [row(-10_000, GROCER, { status: "excluded" }), "ledger-excluded"],
    ] as const;
    for (const [entry, reason] of reasons) {
      expect(classify(entry, P, NONE)).toMatchObject({ reason, counted: false, contributionCents: 0 });
    }
  });

  it("follows the owner's include and exclude choices", () => {
    const uncategorised = row(-2500, null);
    const included = classify(uncategorised, P, { excluded: [], included: [uncategorised.id] });
    expect(included).toMatchObject({ reason: "owner-included", counted: true, contributionCents: 2500 });

    const grocer = row(-2500, GROCER);
    expect(classify(grocer, P, { excluded: [grocer.id], included: [] })).toMatchObject({ reason: "owner-excluded", counted: false });
    // Including a row that already counts keeps the heuristic's reason.
    expect(classify(grocer, P, { excluded: [], included: [grocer.id] }).reason).toBe("counted");
    // An included doctor visit still counts double.
    const doctor = row(-1000, DOCTOR, { status: "excluded" });
    expect(classify(doctor, P, { excluded: [], included: [doctor.id] })).toMatchObject({ multiplier: 2, contributionCents: 2000 });
  });

  it("drops internal transfers and plain income before anything else", () => {
    expect(isRelevant(row(-20_000, "Equity:Internal-transfer:Account-transfer", { transferId: "x" }))).toBe(false);
    expect(isRelevant(row(-20_000, GROCER, { transferId: "x" }))).toBe(false);
    expect(isRelevant(row(150_000, "Income:Salary:Net-salary"))).toBe(false);
    expect(isRelevant(row(500, GROCER))).toBe(true);
    expect(isRelevant(row(-1, null))).toBe(true);
    expect(isRelevant(row(0, GROCER))).toBe(false);
    // Interest credited sits under Non-Consumption: it is income, not a refund.
    expect(isRelevant(row(42, "Expenses:Non-Consumption:Interest-Income"))).toBe(false);
    expect(isRelevant(row(42, "Expenses:Excluded:Cash"))).toBe(false);
  });
});

describe("person result", () => {
  const person = { person: "Demo Person", incomeCents: 2_000_000, exempt: false };

  it("adds up counted spend, doubles health, and excludes transfers", () => {
    const rows = [
      row(-100_000, GROCER),
      row(-20_000, DOCTOR),
      row(-500_000, "Equity:Internal-transfer:Account-transfer", { transferId: "tr1" }),
      row(-500_000, GROCER, { transferId: "tr2" }),
      row(-30_000, "Expenses:Excluded:Cash"),
      row(5_000, GROCER), // a refund
      row(-70_000, GROCER, { person: "Someone Else" }),
    ];
    const result = personResult(person, rows, P, NONE);
    expect(result.requiredCents).toBe(600_000);
    expect(result.plainCents).toBe(115_000);
    expect(result.healthCents).toBe(20_000);
    expect(result.healthBonusCents).toBe(20_000);
    expect(result.countedCents).toBe(135_000);
    expect(result.shortfallCents).toBe(465_000);
    expect(result.surplusCents).toBe(0);
    expect(result.surchargeCents).toBe(102_300);
    expect(result.rows).toHaveLength(4);
    expect(result.notCounted).toEqual([{ reason: "cash-tax-loan", count: 1, cents: 30_000 }]);
  });

  it("reports a surplus once the requirement is met", () => {
    const result = personResult({ ...person, incomeCents: 100_000 }, [row(-40_000, GROCER)], P, NONE);
    expect(result).toMatchObject({ requiredCents: 30_000, shortfallCents: 0, surplusCents: 10_000, surchargeCents: 0 });
  });

  it("has no requirement when exempt and unknown figures without income", () => {
    const exempt = personResult({ ...person, exempt: true }, [row(-40_000, GROCER)], P, NONE);
    expect(exempt).toMatchObject({ requiredCents: 0, shortfallCents: 0, surplusCents: 40_000 });
    const unknown = personResult({ ...person, incomeCents: null }, [row(-40_000, GROCER)], P, NONE);
    expect(unknown).toMatchObject({ requiredCents: null, shortfallCents: null, surplusCents: null, surchargeCents: null });
  });

  it("never lets refunds push the total below zero", () => {
    const result = personResult(person, [row(9_000, GROCER), row(-1_000, GROCER)], P, NONE);
    expect(result.countedCents).toBe(0);
    expect(result.plainCents).toBe(0);
  });

  it("sorts newest first", () => {
    const result = personResult(person, [row(-1, GROCER, { postedAt: "2026-01-01" }), row(-1, GROCER, { postedAt: "2026-05-01" }), row(-1, GROCER, { postedAt: "2026-05-01" })], P, NONE);
    expect(result.rows.map((entry) => entry.postedAt)).toEqual(["2026-05-01", "2026-05-01", "2026-01-01"]);
  });
});

describe("joint shortfall", () => {
  const base = { person: "a", incomeCents: 0, exempt: false };
  it("lets one spouse's surplus cover the other's shortfall", () => {
    const short = personResult({ ...base, person: "a", incomeCents: 1_000_000 }, [row(-100_000, GROCER, { person: "a" })], P, NONE);
    const over = personResult({ ...base, person: "b", incomeCents: 100_000 }, [row(-130_000, GROCER, { person: "b" })], P, NONE);
    expect(short.shortfallCents).toBe(200_000);
    expect(over.surplusCents).toBe(100_000);
    expect(jointShortfall([short, over])).toBe(100_000);
  });

  it("is unknown while any income is missing", () => {
    const unknown = personResult({ ...base, incomeCents: null }, [], P, NONE);
    expect(jointShortfall([unknown])).toBeNull();
  });
});

describe("weeks left", () => {
  it("counts today and rounds weeks down", () => {
    expect(timeLeft(2026, "2026-12-08")).toEqual({ daysLeft: 24, weeksLeft: 3, closed: false });
    expect(timeLeft(2026, "2026-12-25")).toEqual({ daysLeft: 7, weeksLeft: 1, closed: false });
    expect(timeLeft(2026, "2026-12-31")).toEqual({ daysLeft: 1, weeksLeft: 0, closed: false });
  });

  it("covers the whole year before it starts, and leap years", () => {
    expect(timeLeft(2026, "2025-11-01")).toEqual({ daysLeft: 365, weeksLeft: 52, closed: false });
    expect(timeLeft(2028, "2028-01-01")).toEqual({ daysLeft: 366, weeksLeft: 52, closed: false });
  });

  it("closes the year after 31 December", () => {
    expect(timeLeft(2025, "2026-01-01")).toEqual({ daysLeft: 0, weeksLeft: 0, closed: true });
  });

  it("spreads the shortfall over the remaining weeks", () => {
    expect(perWeekNeeded(70_000, timeLeft(2026, "2026-12-18"))).toBe(35_000);
    expect(perWeekNeeded(10_000, timeLeft(2026, "2026-12-31"))).toBe(10_000);
    expect(perWeekNeeded(0, timeLeft(2026, "2026-12-01"))).toBeNull();
    expect(perWeekNeeded(10_000, timeLeft(2025, "2026-02-01"))).toBeNull();
  });

  it("phrases the alert in weeks, then days, then as closed", () => {
    expect(shortfallAlert(123_456, timeLeft(2026, "2026-12-08"), 2026)).toBe("€1,234.56 short, 3 weeks left");
    expect(shortfallAlert(100, timeLeft(2026, "2026-12-25"), 2026)).toBe("€1.00 short, 1 week left");
    expect(shortfallAlert(100, timeLeft(2026, "2026-12-30"), 2026)).toBe("€1.00 short, 2 days left");
    expect(shortfallAlert(100, timeLeft(2026, "2026-12-31"), 2026)).toBe("€1.00 short, 1 day left");
    expect(shortfallAlert(100, timeLeft(2025, "2026-03-01"), 2025)).toBe("€1.00 short for 2025");
  });

  it("phrases the alert in Greek", () => {
    expect(shortfallAlert(123_456, timeLeft(2026, "2026-12-08"), 2026, "EUR", "el")).toBe(
      "Λείπουν 1.234,56 €, απομένουν 3 εβδομάδες",
    );
    expect(shortfallAlert(100, timeLeft(2026, "2026-12-31"), 2026, "EUR", "el")).toBe("Λείπουν 1,00 €, απομένει 1 ημέρα");
    expect(shortfallAlert(100, timeLeft(2025, "2026-03-01"), 2025, "EUR", "el")).toBe("Λείπουν 1,00 € για το 2025");
  });
});
