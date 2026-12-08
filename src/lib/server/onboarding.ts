import { and, count, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, statements } from "@/db/schema";
import { aiReady } from "@/lib/settings";

export type OnboardingStep = { id: "account" | "ai" | "import"; label: string; done: boolean; href: string; hint: string };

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
    {
      id: "account",
      label: "Create an account",
      done: ownAccounts > 0,
      href: "/import",
      hint: "Organisation, person and account type for your first statement.",
    },
    {
      id: "ai",
      label: "Set an API key or a local endpoint",
      done: aiReady(),
      href: "/settings",
      hint: "Optional: parsing, rules and manual categorisation work without a model; AI drafts and suggestions need an OpenRouter key or an OpenAI-compatible endpoint (Ollama, LM Studio).",
    },
    {
      id: "import",
      label: "Import your first statement",
      done: ownImports > 0,
      href: "/import",
      hint: "Approve the parser on the preview and the rows land in the ledger.",
    },
  ];

  return { steps, complete: steps.every((step) => step.done), demoLoaded: demoAccounts > 0 };
}
