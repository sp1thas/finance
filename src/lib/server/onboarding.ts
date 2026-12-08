import { and, count, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, statements } from "@/db/schema";
import { aiReady } from "@/lib/settings";

/** Labels and hints live in the "overview" dictionary under `onboarding.<id>` and `onboarding.<id>Hint`. */
export type OnboardingStep = { id: "account" | "ai" | "import"; done: boolean; href: string };

export type OnboardingStatus = {
  steps: OnboardingStep[];
  complete: boolean;
  demoLoaded: boolean;
};

/**
 * The first-run checklist, read from the ledger itself so it reflects real
 * progress. Demo accounts and statements do not count: they show the flow,
 * they are not the owner's setup.
 */
export function onboardingStatus(): OnboardingStatus {
  const db = getDb();
  const ownAccounts = Number(
    db.select({ value: count() }).from(accounts).where(eq(accounts.isDemo, false)).get()?.value ?? 0,
  );
  const demoAccounts = Number(
    db.select({ value: count() }).from(accounts).where(eq(accounts.isDemo, true)).get()?.value ?? 0,
  );
  const ownImports = Number(
    db
      .select({ value: count() })
      .from(statements)
      .where(and(eq(statements.isDemo, false), eq(statements.status, "imported")))
      .get()?.value ?? 0,
  );

  const steps: OnboardingStep[] = [
    { id: "account", done: ownAccounts > 0, href: "/import" },
    { id: "ai", done: aiReady(), href: "/settings" },
    { id: "import", done: ownImports > 0, href: "/import" },
  ];

  return { steps, complete: steps.every((step) => step.done), demoLoaded: demoAccounts > 0 };
}
