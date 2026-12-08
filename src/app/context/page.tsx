import type { Metadata } from "next";
import { headers } from "next/headers";
import { getT } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/primitives";
import { currentMonth } from "@/lib/context/budgets";
import { listTokens, recentAudit } from "@/lib/mcp/tokens";
import { budgetStatus, loadBudgets, loadHousehold, loadPeople } from "@/lib/server/context";
import { terminalCategories } from "@/lib/server/categories";
import { BudgetEditor } from "./budget-editor";
import { HouseholdForm } from "./household-form";
import { McpCard } from "./mcp-card";
import { PersonCard } from "./person-card";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("context");
  return { title: t("metaTitle") };
}

export default async function ContextPage() {
  const household = loadHousehold();
  const people = loadPeople();
  const budgets = loadBudgets();
  const status = budgetStatus(currentMonth());
  const tokens = listTokens();
  const audit = recentAudit(8);
  const categories = terminalCategories();
  const t = await getT("context");

  const headerList = await headers();
  const host = headerList.get("host") ?? "localhost:3000";
  const proto = headerList.get("x-forwarded-proto") ?? "http";
  const endpoint = `${proto}://${host}/api/mcp`;

  return (
    <>
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
      />

      <McpCard endpoint={endpoint} initialTokens={tokens} audit={audit} />

      <HouseholdForm
        household={{
          name: household.name,
          country: household.country,
          city: household.city,
          baseCurrency: household.baseCurrency,
          taxYearStartMonth: household.taxYearStartMonth,
          householdSize: household.householdSize,
          dependants: household.dependants,
          housingTenure: household.housingTenure,
          monthlyHousingCostCents: household.monthlyHousingCostCents,
          mortgageRatePct: household.mortgageRatePct,
          mortgageEndDate: household.mortgageEndDate,
          emergencyFundTargetMonths: household.emergencyFundTargetMonths,
          savingsRateTargetPct: household.savingsRateTargetPct,
          riskTolerance: household.riskTolerance,
          vehicles: household.vehicles,
          goals: household.goals,
          notes: household.notes,
        }}
      />

      <BudgetEditor
        budgets={budgets}
        categories={categories}
        status={status}
        currency={household.baseCurrency}
      />

      <div className="mb-3 flex items-end justify-between">
        <div>
          <h2 className="text-sm font-semibold text-ink">{t("peopleTitle")}</h2>
          <p className="text-[12px] text-muted">{t("peopleDescription")}</p>
        </div>
      </div>

      {people.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-[13px] text-faint">
          {t("noPeople")}
        </p>
      ) : (
        <div className="space-y-4">
          {people.map((entry) => (
            <PersonCard
              key={entry.person}
              person={entry.person}
              accountCount={entry.accountCount}
              currency={household.baseCurrency}
              profile={
                entry.profile
                  ? {
                      person: entry.profile.person,
                      displayName: entry.profile.displayName,
                      birthDate: entry.profile.birthDate,
                      employmentType: entry.profile.employmentType,
                      jobTitle: entry.profile.jobTitle,
                      employer: entry.profile.employer,
                      employmentStartDate: entry.profile.employmentStartDate,
                      netSalaryAnnualCents: entry.profile.netSalaryAnnualCents,
                      variablePayAnnualCents: entry.profile.variablePayAnnualCents,
                      currency: entry.profile.currency,
                      payFrequency: entry.profile.payFrequency,
                      taxResidency: entry.profile.taxResidency,
                      dependants: entry.profile.dependants,
                      retirementTargetAge: entry.profile.retirementTargetAge,
                      notes: entry.profile.notes,
                    }
                  : null
              }
            />
          ))}
        </div>
      )}
    </>
  );
}
