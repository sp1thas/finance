"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Plus, Trash2 } from "lucide-react";
import { Button, Card, CardBody, CardHeader, Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { ApiError, patchJson } from "@/lib/client";

export type HouseholdView = {
  name: string | null;
  country: string | null;
  city: string | null;
  baseCurrency: string;
  taxYearStartMonth: number;
  householdSize: number | null;
  dependants: number | null;
  housingTenure: string | null;
  monthlyHousingCostCents: number | null;
  mortgageRatePct: number | null;
  mortgageEndDate: string | null;
  emergencyFundTargetMonths: number | null;
  savingsRateTargetPct: number | null;
  riskTolerance: string | null;
  vehicles: number | null;
  goals: string | null;
  notes: string | null;
};

type Goal = { label: string; target: string; dueDate: string };

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const centsToMajor = (cents: number | null) => (cents == null ? "" : (cents / 100).toFixed(2));
const toCents = (value: string) => {
  if (!value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number * 100) : null;
};
const toInt = (value: string) => {
  if (!value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : null;
};
const toFloat = (value: string) => {
  if (!value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};
const text = (value: string) => (value.trim() ? value.trim() : null);

function parseGoals(raw: string | null): Goal[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { label: string; targetCents: number; dueDate?: string | null }[];
    return parsed.map((goal) => ({
      label: goal.label,
      target: (goal.targetCents / 100).toFixed(2),
      dueDate: goal.dueDate ?? "",
    }));
  } catch {
    return [];
  }
}

export function HouseholdForm({ household }: { household: HouseholdView }) {
  const router = useRouter();
  const [form, setForm] = useState({
    name: household.name ?? "",
    country: household.country ?? "",
    city: household.city ?? "",
    baseCurrency: household.baseCurrency ?? "EUR",
    taxYearStartMonth: String(household.taxYearStartMonth ?? 1),
    householdSize: household.householdSize?.toString() ?? "",
    dependants: household.dependants?.toString() ?? "",
    housingTenure: household.housingTenure ?? "",
    monthlyHousingCost: centsToMajor(household.monthlyHousingCostCents),
    mortgageRatePct: household.mortgageRatePct?.toString() ?? "",
    mortgageEndDate: household.mortgageEndDate ?? "",
    emergencyFundTargetMonths: household.emergencyFundTargetMonths?.toString() ?? "",
    savingsRateTargetPct: household.savingsRateTargetPct?.toString() ?? "",
    riskTolerance: household.riskTolerance ?? "",
    vehicles: household.vehicles?.toString() ?? "",
    notes: household.notes ?? "",
  });
  const [goals, setGoals] = useState<Goal[]>(parseGoals(household.goals));
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (key: keyof typeof form, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  const save = async () => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await patchJson("/api/context", {
        scope: "household",
        patch: {
          name: text(form.name),
          country: text(form.country),
          city: text(form.city),
          baseCurrency: form.baseCurrency.trim().toUpperCase() || "EUR",
          taxYearStartMonth: toInt(form.taxYearStartMonth) ?? 1,
          householdSize: toInt(form.householdSize),
          dependants: toInt(form.dependants),
          housingTenure: form.housingTenure || null,
          monthlyHousingCostCents: toCents(form.monthlyHousingCost),
          mortgageRatePct: toFloat(form.mortgageRatePct),
          mortgageEndDate: text(form.mortgageEndDate),
          emergencyFundTargetMonths: toInt(form.emergencyFundTargetMonths),
          savingsRateTargetPct: toInt(form.savingsRateTargetPct),
          riskTolerance: form.riskTolerance || null,
          vehicles: toInt(form.vehicles),
          goals: goals
            .filter((goal) => goal.label.trim())
            .map((goal) => ({
              label: goal.label.trim(),
              targetCents: toCents(goal.target) ?? 0,
              dueDate: text(goal.dueDate),
            })),
          notes: text(form.notes),
        },
      });
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2000);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not save the household");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mb-6">
      <CardHeader
        title="Household"
        description="The frame the advice is measured in: where you live, how you live, and what you are aiming for."
        actions={
          <Button variant="primary" size="sm" onClick={save} disabled={busy}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            Save
          </Button>
        }
      />
      <CardBody className="space-y-4">
        {error ? <p className="text-[12px] text-danger">{error}</p> : null}
        {saved ? <p className="text-[12px] text-accent">Saved</p> : null}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Household name">
            <Input value={form.name} onChange={(event) => set("name", event.target.value)} placeholder="Papadopoulos" />
          </Field>
          <Field label="Country">
            <Input value={form.country} onChange={(event) => set("country", event.target.value)} placeholder="Greece" />
          </Field>
          <Field label="City">
            <Input value={form.city} onChange={(event) => set("city", event.target.value)} placeholder="Athens" />
          </Field>
          <Field label="Base currency">
            <Input
              value={form.baseCurrency}
              onChange={(event) => set("baseCurrency", event.target.value.toUpperCase())}
              maxLength={3}
              placeholder="EUR"
            />
          </Field>
          <Field label="Tax year starts" hint="April for the UK, January for Greece.">
            <Select value={form.taxYearStartMonth} onChange={(event) => set("taxYearStartMonth", event.target.value)}>
              {MONTHS.map((month, index) => (
                <option key={month} value={index + 1}>
                  {month}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Household size">
              <Input
                type="number"
                min={0}
                value={form.householdSize}
                onChange={(event) => set("householdSize", event.target.value)}
              />
            </Field>
            <Field label="Dependants">
              <Input
                type="number"
                min={0}
                value={form.dependants}
                onChange={(event) => set("dependants", event.target.value)}
              />
            </Field>
          </div>

          <Field label="Housing">
            <Select value={form.housingTenure} onChange={(event) => set("housingTenure", event.target.value)}>
              <option value="">Not set</option>
              <option value="own">Own</option>
              <option value="rent">Rent</option>
              <option value="family">With family</option>
              <option value="other">Other</option>
            </Select>
          </Field>
          <Field label="Monthly housing cost" hint="Rent or mortgage payment, in the base currency.">
            <Input
              type="number"
              min={0}
              step="0.01"
              value={form.monthlyHousingCost}
              onChange={(event) => set("monthlyHousingCost", event.target.value)}
              placeholder="800.00"
            />
          </Field>
          <Field label="Mortgage rate %">
            <Input
              type="number"
              min={0}
              step="0.01"
              value={form.mortgageRatePct}
              onChange={(event) => set("mortgageRatePct", event.target.value)}
              placeholder="3.40"
            />
          </Field>
          <Field label="Mortgage ends">
            <Input
              type="date"
              value={form.mortgageEndDate}
              onChange={(event) => set("mortgageEndDate", event.target.value)}
            />
          </Field>
          <Field label="Emergency fund target" hint="Months of expenses.">
            <Input
              type="number"
              min={0}
              value={form.emergencyFundTargetMonths}
              onChange={(event) => set("emergencyFundTargetMonths", event.target.value)}
              placeholder="6"
            />
          </Field>
          <Field label="Savings rate target %">
            <Input
              type="number"
              min={0}
              max={100}
              value={form.savingsRateTargetPct}
              onChange={(event) => set("savingsRateTargetPct", event.target.value)}
              placeholder="20"
            />
          </Field>
          <Field label="Risk tolerance">
            <Select value={form.riskTolerance} onChange={(event) => set("riskTolerance", event.target.value)}>
              <option value="">Not set</option>
              <option value="conservative">Conservative</option>
              <option value="balanced">Balanced</option>
              <option value="aggressive">Aggressive</option>
            </Select>
          </Field>
          <Field label="Vehicles">
            <Input
              type="number"
              min={0}
              value={form.vehicles}
              onChange={(event) => set("vehicles", event.target.value)}
            />
          </Field>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[12px] font-medium uppercase tracking-wider text-faint">Goals</span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setGoals((current) => [...current, { label: "", target: "", dueDate: "" }])}
            >
              <Plus className="h-3.5 w-3.5" />
              Add goal
            </Button>
          </div>
          {goals.length === 0 ? (
            <p className="text-[12px] text-faint">No goals yet. An advisor can only prioritise against something.</p>
          ) : (
            <ul className="space-y-2">
              {goals.map((goal, index) => (
                <li key={index} className="flex flex-wrap items-end gap-2">
                  <div className="min-w-[160px] flex-1">
                    <Input
                      value={goal.label}
                      placeholder="Emergency fund of €6,000"
                      onChange={(event) =>
                        setGoals((current) =>
                          current.map((entry, position) =>
                            position === index ? { ...entry, label: event.target.value } : entry,
                          ),
                        )
                      }
                    />
                  </div>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={goal.target}
                    placeholder="Target"
                    className="w-[130px]"
                    onChange={(event) =>
                      setGoals((current) =>
                        current.map((entry, position) =>
                          position === index ? { ...entry, target: event.target.value } : entry,
                        ),
                      )
                    }
                  />
                  <Input
                    type="date"
                    value={goal.dueDate}
                    className="w-[160px]"
                    onChange={(event) =>
                      setGoals((current) =>
                        current.map((entry, position) =>
                          position === index ? { ...entry, dueDate: event.target.value } : entry,
                        ),
                      )
                    }
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setGoals((current) => current.filter((_, position) => position !== index))}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <Field label="Notes" hint="Anything the numbers do not say.">
          <Textarea
            value={form.notes}
            onChange={(event) => set("notes", event.target.value)}
            className="min-h-20"
            placeholder="School fees due in September. Expects a bonus in December."
          />
        </Field>
      </CardBody>
    </Card>
  );
}
