import { and, asc, eq, gte, lte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { budgets, householdContext, personContext, transactions } from "@/db/schema";
import {
  budgetProgress,
  monthWindow,
  sumForPath,
  type BudgetStatus,
  type BudgetStatusRow,
} from "@/lib/context/budgets";
import { categoryByPath, loadAccounts } from "./categories";

export const HOUSEHOLD_ID = "household";

export type PersonProfile = typeof personContext.$inferSelect;
export type HouseholdProfile = typeof householdContext.$inferSelect;

export type PersonEntry = {
  person: string;
  accountCount: number;
  profile: PersonProfile | null;
};

export function loadHousehold(): HouseholdProfile {
  const db = getDb();
  const row = db.select().from(householdContext).where(eq(householdContext.id, HOUSEHOLD_ID)).get();
  if (row) return row;

  const now = new Date().toISOString();
  db.insert(householdContext)
    .values({ id: HOUSEHOLD_ID, baseCurrency: "EUR", taxYearStartMonth: 1, updatedAt: now })
    .onConflictDoNothing()
    .run();
  return db.select().from(householdContext).where(eq(householdContext.id, HOUSEHOLD_ID)).get()!;
}

export function saveHousehold(
  patch: Omit<Partial<HouseholdProfile>, "id" | "updatedAt">,
): HouseholdProfile {
  const db = getDb();
  loadHousehold();
  db.update(householdContext)
    .set({ ...patch, updatedAt: new Date().toISOString() })
    .where(eq(householdContext.id, HOUSEHOLD_ID))
    .run();
  return loadHousehold();
}

export function loadPeople(): PersonEntry[] {
  const db = getDb();
  const roster = new Map<string, number>();
  for (const account of loadAccounts()) {
    roster.set(account.person, (roster.get(account.person) ?? 0) + 1);
  }
  const profiles = new Map(
    db.select().from(personContext).all().map((profile) => [profile.person, profile]),
  );

  return [...roster.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([person, accountCount]) => ({
      person,
      accountCount,
      profile: profiles.get(person) ?? null,
    }));
}

export function savePerson(
  person: string,
  patch: Omit<Partial<PersonProfile>, "person" | "updatedAt">,
): PersonProfile {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = db.select().from(personContext).where(eq(personContext.person, person)).get();

  if (existing) {
    db.update(personContext)
      .set({ ...patch, updatedAt: now })
      .where(eq(personContext.person, person))
      .run();
  } else {
    db.insert(personContext)
      .values({ person, ...patch, updatedAt: now })
      .run();
  }

  return db.select().from(personContext).where(eq(personContext.person, person)).get()!;
}

export type BudgetEntry = {
  categoryPath: string;
  label: string;
  monthlyCents: number;
  updatedAt: string;
};

function budgetLabel(path: string): string {
  return path.split(":").slice(1).join(" › ");
}

export function loadBudgets(): BudgetEntry[] {
  return getDb()
    .select()
    .from(budgets)
    .orderBy(asc(budgets.categoryPath))
    .all()
    .map((row) => ({
      categoryPath: row.categoryPath,
      label: budgetLabel(row.categoryPath),
      monthlyCents: row.monthlyCents,
      updatedAt: row.updatedAt,
    }));
}

export function upsertBudget(categoryPath: string, monthlyCents: number): BudgetEntry | null {
  const category = categoryByPath(categoryPath);
  if (!category) return null;

  const db = getDb();
  const now = new Date().toISOString();
  db.insert(budgets)
    .values({ categoryPath: category.path, monthlyCents, updatedAt: now })
    .onConflictDoUpdate({
      target: budgets.categoryPath,
      set: { monthlyCents, updatedAt: now },
    })
    .run();

  return {
    categoryPath: category.path,
    label: budgetLabel(category.path),
    monthlyCents,
    updatedAt: now,
  };
}

export function deleteBudget(categoryPath: string): boolean {
  const db = getDb();
  const existing = db.select().from(budgets).where(eq(budgets.categoryPath, categoryPath)).get();
  if (!existing) return false;
  db.delete(budgets).where(eq(budgets.categoryPath, categoryPath)).run();
  return true;
}

/** Caps against the actual outflows of one month. */
export function budgetStatus(month: string): BudgetStatus {
  const db = getDb();
  const { start, end } = monthWindow(month);

  const spendRows = db
    .select({
      path: transactions.categoryPath,
      spent: sql<number>`coalesce(sum(-${transactions.amountCents}), 0)`,
    })
    .from(transactions)
    .where(
      and(
        sql`${transactions.amountCents} < 0`,
        gte(transactions.postedAt, start),
        lte(transactions.postedAt, end),
        sql`${transactions.categoryPath} is not null`,
      ),
    )
    .groupBy(transactions.categoryPath)
    .all();

  const spendByPath = new Map<string, number>();
  for (const row of spendRows) {
    if (row.path) spendByPath.set(row.path, Number(row.spent));
  }

  const rows: BudgetStatusRow[] = loadBudgets().map((budget) => {
    const spentCents = sumForPath(spendByPath, budget.categoryPath);
    const progress = budgetProgress(budget.monthlyCents, spentCents);
    return {
      categoryPath: budget.categoryPath,
      label: budget.label,
      capCents: budget.monthlyCents,
      spentCents,
      ...progress,
    };
  });

  return {
    month,
    start,
    end,
    rows,
    totalCapCents: rows.reduce((total, row) => total + row.capCents, 0),
    totalSpentCents: rows.reduce((total, row) => total + row.spentCents, 0),
  };
}

/** Distinct persons that actually have an account. */
export function accountPersons(): string[] {
  return [...new Set(loadAccounts().map((account) => account.person))].sort();
}
