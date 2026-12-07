import { z } from "zod";
import {
  deleteBudget,
  saveHousehold,
  savePerson,
  upsertBudget,
} from "@/lib/server/context";
import { bad, fail, json, readJson } from "@/lib/server/http";

const optionalText = z.string().trim().max(120).nullish();
const optionalDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .nullish();
const optionalCents = z.number().int().min(0).max(100_000_000).nullish();
const optionalCount = z.number().int().min(0).max(50).nullish();

const personPatch = z.object({
  displayName: optionalText,
  birthDate: optionalDate,
  employmentType: z
    .enum(["employee", "self-employed", "freelance", "unemployed", "retired", "student", "other"])
    .nullish(),
  jobTitle: optionalText,
  employer: optionalText,
  employmentStartDate: optionalDate,
  netSalaryAnnualCents: optionalCents,
  variablePayAnnualCents: optionalCents,
  currency: z.string().trim().length(3).nullish(),
  payFrequency: z.enum(["monthly", "biweekly", "weekly", "irregular"]).nullish(),
  taxResidency: optionalText,
  dependants: optionalCount,
  retirementTargetAge: z.number().int().min(30).max(100).nullish(),
  notes: z.string().max(2000).nullish(),
});

const goalSchema = z.object({
  label: z.string().trim().min(1).max(80),
  targetCents: z.number().int().min(0).max(100_000_000),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
});

const householdPatch = z.object({
  name: optionalText,
  country: optionalText,
  city: optionalText,
  baseCurrency: z.string().trim().length(3).optional(),
  taxYearStartMonth: z.number().int().min(1).max(12).optional(),
  householdSize: optionalCount,
  dependants: optionalCount,
  housingTenure: z.enum(["own", "rent", "family", "other"]).nullish(),
  monthlyHousingCostCents: optionalCents,
  mortgageRatePct: z.number().min(0).max(30).nullish(),
  mortgageEndDate: optionalDate,
  emergencyFundTargetMonths: z.number().int().min(0).max(60).nullish(),
  savingsRateTargetPct: z.number().int().min(0).max(100).nullish(),
  riskTolerance: z.enum(["conservative", "balanced", "aggressive"]).nullish(),
  vehicles: optionalCount,
  goals: z.array(goalSchema).max(20).nullish(),
  notes: z.string().max(4000).nullish(),
});

const patchBody = z.union([
  z.object({ scope: z.literal("household"), patch: householdPatch }),
  z.object({ scope: z.literal("person"), person: z.string().trim().min(1).max(60), patch: personPatch }),
]);

function defined<T extends Record<string, unknown>>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as Partial<T>;
}

export async function PATCH(request: Request) {
  try {
    const body = patchBody.parse(await readJson(request));

    if (body.scope === "household") {
      const patch = defined(body.patch);
      const { goals, ...rest } = patch;
      const household = saveHousehold({
        ...rest,
        ...(goals !== undefined ? { goals: goals ? JSON.stringify(goals) : null } : {}),
      });
      return json({ household });
    }

    const person = savePerson(body.person, defined(body.patch));
    return json({ person });
  } catch (error) {
    return fail(error);
  }
}

const budgetBody = z.object({
  categoryPath: z.string().min(3),
  monthlyCents: z.number().int().min(0).max(100_000_000),
});

export async function PUT(request: Request) {
  try {
    const body = budgetBody.parse(await readJson(request));
    const budget = upsertBudget(body.categoryPath, body.monthlyCents);
    if (!budget) return bad("Unknown category", 422);
    return json({ budget });
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const body = z.object({ categoryPath: z.string().min(3) }).parse(await readJson(request));
    if (!deleteBudget(body.categoryPath)) return bad("Budget not found", 404);
    return json({ deleted: true });
  } catch (error) {
    return fail(error);
  }
}
