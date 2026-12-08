import { and, eq, gte, lte } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, settings, transactions } from "@/db/schema";
import {
  jointShortfall,
  personResult,
  timeLeft,
  type ESpendingRow,
  type Overrides,
  type PersonResult,
  type TimeLeft,
} from "@/lib/tax/espending";
import { paramsForYear, type GreekESpendingParams } from "@/lib/tax/gr-espending-params";
import { loadPeople } from "./context";

/** Owner choices for the tracker, stored as one settings row (no schema change). */
export const ESPENDING_SETTINGS_KEY = "eSpending";

export type PersonChoice = { taxableIncomeCents?: number | null; exempt?: boolean };

export type ESpendingChoices = Overrides & { people: Record<string, PersonChoice> };

const EMPTY: ESpendingChoices = { excluded: [], included: [], people: {} };

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

export function loadChoices(): ESpendingChoices {
  const row = getDb().select().from(settings).where(eq(settings.key, ESPENDING_SETTINGS_KEY)).get();
  if (!row) return { ...EMPTY, people: {} };
  try {
    const parsed = JSON.parse(row.value) as Partial<ESpendingChoices>;
    const people: Record<string, PersonChoice> = {};
    if (parsed.people && typeof parsed.people === "object") {
      for (const [person, choice] of Object.entries(parsed.people)) {
        if (!choice || typeof choice !== "object") continue;
        people[person] = {
          taxableIncomeCents: Number.isInteger(choice.taxableIncomeCents) ? choice.taxableIncomeCents : null,
          exempt: choice.exempt === true,
        };
      }
    }
    return { excluded: strings(parsed.excluded), included: strings(parsed.included), people };
  } catch {
    return { ...EMPTY, people: {} };
  }
}

function saveChoices(choices: ESpendingChoices): ESpendingChoices {
  const db = getDb();
  const now = new Date().toISOString();
  const value = JSON.stringify(choices);
  db.insert(settings)
    .values({ key: ESPENDING_SETTINGS_KEY, value, updatedAt: now })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: now } })
    .run();
  return choices;
}

/** Count, leave out, or return a transaction to the heuristic's decision. */
export function setItemChoice(transactionId: string, choice: "include" | "exclude" | "auto"): ESpendingChoices {
  const current = loadChoices();
  const excluded = current.excluded.filter((id) => id !== transactionId);
  const included = current.included.filter((id) => id !== transactionId);
  if (choice === "exclude") excluded.push(transactionId);
  if (choice === "include") included.push(transactionId);
  return saveChoices({ ...current, excluded, included });
}

export function setPersonChoice(person: string, patch: PersonChoice): ESpendingChoices {
  const current = loadChoices();
  const previous = current.people[person] ?? {};
  return saveChoices({ ...current, people: { ...current.people, [person]: { ...previous, ...patch } } });
}

export function loadYearRows(year: number): ESpendingRow[] {
  return getDb()
    .select({
      id: transactions.id,
      postedAt: transactions.postedAt,
      amountCents: transactions.amountCents,
      currency: transactions.currency,
      categoryPath: transactions.categoryPath,
      status: transactions.status,
      transferId: transactions.transferId,
      description: transactions.description,
      person: accounts.person,
      accountType: accounts.type,
    })
    .from(transactions)
    .innerJoin(accounts, eq(transactions.accountId, accounts.id))
    .where(and(gte(transactions.postedAt, `${year}-01-01`), lte(transactions.postedAt, `${year}-12-31`)))
    .all();
}

export type PersonTracker = PersonResult & {
  /** Income from Context (net salary plus variable pay), before any override. */
  contextIncomeCents: number | null;
  incomeOverridden: boolean;
};

export type ESpendingReport = {
  year: number;
  params: GreekESpendingParams;
  assumed: boolean;
  time: TimeLeft;
  people: PersonTracker[];
  jointShortfallCents: number | null;
  internalTransferCount: number;
};

export function eSpendingReport(year: number, today: string = new Date().toISOString().slice(0, 10)): ESpendingReport {
  const { params, assumed } = paramsForYear(year);
  const rows = loadYearRows(year);
  const choices = loadChoices();

  const people = loadPeople().map((entry) => {
    const profile = entry.profile;
    const contextIncome =
      profile && (profile.netSalaryAnnualCents != null || profile.variablePayAnnualCents != null)
        ? (profile.netSalaryAnnualCents ?? 0) + (profile.variablePayAnnualCents ?? 0)
        : null;
    const choice = choices.people[entry.person] ?? {};
    const override = choice.taxableIncomeCents ?? null;
    const result = personResult(
      { person: entry.person, incomeCents: override ?? contextIncome, exempt: choice.exempt === true },
      rows,
      params,
      choices,
    );
    return { ...result, contextIncomeCents: contextIncome, incomeOverridden: override !== null };
  });

  return {
    year,
    params,
    assumed,
    time: timeLeft(year, today),
    people,
    jointShortfallCents: people.length > 1 ? jointShortfall(people) : null,
    internalTransferCount: rows.filter((row) => row.transferId).length,
  };
}
