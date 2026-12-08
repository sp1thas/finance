import { money } from "@/lib/format";
import type { Reason, TimeLeft } from "./espending";

/** User-facing strings for the e-spending tracker, kept together for translation. */

export const REASON_LABELS: Record<Reason, string> = {
  counted: "Counted",
  "health-double": "Counted twice (health)",
  "owner-included": "Counted (you included it)",
  "owner-excluded": "Left out by you",
  "ledger-excluded": "Excluded in the ledger",
  uncategorised: "Uncategorised",
  "not-spending": "Not spending (income or equity)",
  "cash-tax-loan": "Cash, taxes, loans or transfers to people",
  "excluded-by-law": "Excluded by law (rent, vehicle purchase)",
  "uncertain-category": "Uncertain (insurance), left out",
  "foreign-currency": "Foreign currency, may be outside the EU/EEA",
};

export const COPY = {
  title: "Greek 30% e-spending",
  eyebrow: "Tax estimate",
  description:
    "How far each person is from the electronic-spending requirement of the Greek income tax code, from the income entered in Context and the card and e-banking outflows in the ledger. Internal transfers are never counted.",
  disclaimer:
    "This is an estimate, not tax advice. The tax return uses the figures banks report to AADE, which can differ from what Pennyloom sees. Check with an accountant before relying on it.",
  noIncome: "Add this person's annual income in Context, or set the taxable income below, to see the requirement.",
  exempt: "Marked exempt: no requirement, and the spending can cover a spouse's shortfall on a joint return.",
  onTrack: "Requirement met",
  noPeople: "No accounts yet. Import a statement first.",
  incomeHint:
    "The law uses real taxable income (salaries, pensions, business, property), usually higher than the net pay entered in Context. Set it here for a closer estimate.",
  jointNote:
    "On a joint return each spouse has their own requirement, but one spouse's surplus can cover the other's shortfall.",
  assumedYear: (year: number) =>
    `No parameters are recorded for ${year}; the latest earlier year's values are used and health spending is not doubled. Treat this year as uncertain.`,
  uncertain: [
    "Income: the estimate uses the income you enter, not the real taxable income on the return.",
    "Which health services count twice is mapped to the outpatient medical, dental and paramedical categories. Hospitals, medicines and labs count once. Psychologists are not named in the decision: they count twice only if filed under those categories.",
    "Insurance premiums and foreign-currency payments are left out until you include them, because the sources read do not settle them.",
    "Not modelled: the reduced 20% rate when rent and loan instalments exceed 60% of income, the €5,000 cap when an account is seized, and moving a spouse's surplus.",
  ],
} as const;

export function shortfallAlert(shortfallCents: number, time: TimeLeft, year: number, currency = "EUR"): string {
  const amount = money(shortfallCents, currency);
  if (time.closed) return `${amount} short for ${year}`;
  if (time.weeksLeft >= 1) return `${amount} short, ${time.weeksLeft} week${time.weeksLeft === 1 ? "" : "s"} left`;
  return `${amount} short, ${time.daysLeft} day${time.daysLeft === 1 ? "" : "s"} left`;
}
