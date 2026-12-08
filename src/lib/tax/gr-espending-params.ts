/**
 * Greek electronic-spending rule (ΚΦΕ ν. 4172/2013, άρθρο 15 παρ. 6, added by
 * ν. 4646/2019 άρθρο 7), one entry per tax year. A change in the law should be
 * a one-line edit here; the calculation in `espending.ts` only reads these values.
 *
 * Reviewed on 2026-12-08 against:
 * - [A1163] ΑΑΔΕ/ΥΠΟΙΚ decision Α.1163/2020 (ΦΕΚ Β' 3119/28-07-2020), which restates the law:
 *   art. 1 and 5 payment methods, art. 2 "30% του πραγματικού εισοδήματος και μέχρι
 *   είκοσι χιλιάδες (20.000) ευρώ δαπανών", art. 3 exemptions, art. 4 qualifying and
 *   excluded spending, art. 6 spouses, art. 7 the 22% surcharge.
 *   https://www.e-nomothesia.gr/kat-oikonomia/forologia/upourgike-apophase-a-1163-2020-phek-3119b-28-7-2020.html
 * - [N4876] ν. 4876/2021 άρθρο 50 παρ. 2: certain health subcategories count at double value.
 * - [Y35565] ΥΑ 35565 ΕΞ 2022 (ΦΕΚ Β' 1369/23-03-2022): the health subcategories (COICOP 06.2.1
 *   medical, 06.2.2 dental, 06.2.3 paramedical services; MCC 8011, 8021, 8031, 8041, 8049, 8099).
 *   https://www.taxheaven.gr/circulars/39127/35565-ex-16-03-2022
 * - [N5246] ν. 5246/2025 άρθρο 4 (ΦΕΚ Α' 198/11-11-2025): double counting extended to 2026.
 *   https://www.taxheaven.gr/law/5246/2025/arthro/4
 * - [N5355] ν. 5355/2026 άρθρο 4 (ΦΕΚ Α' 188/13-11-2026) and ΑΑΔΕ circular Ο.3055/2026:
 *   double counting extended to 2027. https://www.taxheaven.gr/circulars/55964/o-3055-2026
 *
 * Money is integer cents; rates are basis points (3000 = 30%).
 */

/** A legal source. `label` is the citation as published; `note` says what it settles, translated in the UI. */
export type Source = { label: string; url: string; note?: "healthDouble" | "doublingTo2026" | "doublingTo2027" };

export type GreekESpendingParams = {
  taxYear: number;
  /** When these values were last checked against the sources. */
  reviewedOn: string;
  /** Share of real income that must be spent electronically, in basis points. */
  requiredRateBps: number;
  /** Ceiling on the required spending itself (not on income), in cents. */
  requiredCapCents: number;
  /** Extra tax on the shortfall, in basis points. */
  surchargeBps: number;
  /** Whether qualifying health services count at double value this year. */
  healthDoubleCount: boolean;
  /** Category subtrees treated as the doubled health services (COICOP 06.2.1, 06.2.2, 06.2.3). */
  healthDoubleCategories: string[];
  /** Category subtrees the law excludes: rent (group 04.1) and vehicle purchases (group 07.1). */
  excludedByLawCategories: string[];
  /** Subtrees whose treatment is not confirmed: left out (conservative) until the owner includes items. */
  uncertainCategories: string[];
  sources: Source[];
};

const SOURCES: Source[] = [
  {
    label: "Α.1163/2020 (ΦΕΚ Β' 3119/2020), ΚΦΕ άρθρο 15 παρ. 6",
    url: "https://www.e-nomothesia.gr/kat-oikonomia/forologia/upourgike-apophase-a-1163-2020-phek-3119b-28-7-2020.html",
  },
  {
    label: "ΥΑ 35565 ΕΞ 2022",
    note: "healthDouble",
    url: "https://www.taxheaven.gr/circulars/39127/35565-ex-16-03-2022",
  },
  { label: "ν. 5246/2025 άρθρο 4", note: "doublingTo2026", url: "https://www.taxheaven.gr/law/5246/2025/arthro/4" },
  {
    label: "ΑΑΔΕ Ο.3055/2026, ν. 5355/2026",
    note: "doublingTo2027",
    url: "https://www.taxheaven.gr/circulars/55964/o-3055-2026",
  },
];

const BASE = {
  reviewedOn: "2026-12-08",
  requiredRateBps: 3000, // [A1163] art. 2
  requiredCapCents: 20_000_00, // [A1163] art. 2: "μέχρι 20.000 ευρώ δαπανών"
  surchargeBps: 2200, // [A1163] art. 7
  healthDoubleCount: true, // [N4876], years 2022–2027 per [N5246], [N5355]
  healthDoubleCategories: [
    "Expenses:Health:Outpatient-care:Medical-services",
    "Expenses:Health:Outpatient-care:Dental-services",
    "Expenses:Health:Outpatient-care:Other-outpatient",
  ],
  excludedByLawCategories: [
    "Expenses:Housing:Actual-rentals", // rent, [A1163] art. 4 group 04
    "Expenses:Transport:Purchase-vehicles", // vehicle purchases, [A1163] art. 4 group 07
  ],
  uncertainCategories: [
    "Expenses:Financial:Insurance", // COICOP group 12, not named in the sources read
  ],
  sources: SOURCES,
} satisfies Omit<GreekESpendingParams, "taxYear">;

export const GR_ESPENDING_PARAMS: Record<number, GreekESpendingParams> = {
  2024: { taxYear: 2024, ...BASE },
  2025: { taxYear: 2025, ...BASE },
  2026: { taxYear: 2026, ...BASE },
  2027: { taxYear: 2027, ...BASE },
};

export type ResolvedParams = {
  params: GreekESpendingParams;
  /** True when the requested year has no entry and the latest earlier one is reused. */
  assumed: boolean;
};

/** The parameters for a tax year, falling back to the closest earlier year that has them. */
export function paramsForYear(year: number): ResolvedParams {
  const exact = GR_ESPENDING_PARAMS[year];
  if (exact) return { params: exact, assumed: false };
  const years = Object.keys(GR_ESPENDING_PARAMS).map(Number).sort((a, b) => a - b);
  const earlier = years.filter((entry) => entry < year);
  const pick = earlier.length > 0 ? earlier[earlier.length - 1] : years[0];
  // The doubling has an end year in law: never assume it carries on past what is enacted.
  return { params: { ...GR_ESPENDING_PARAMS[pick], taxYear: year, healthDoubleCount: false }, assumed: true };
}
