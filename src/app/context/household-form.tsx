"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Plus, Trash2 } from "lucide-react";
import { Button, Card, CardBody, CardHeader, Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { ApiError, patchJson } from "@/lib/client";
import { useFormat, useT } from "@/lib/i18n/client";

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

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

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
  const t = useT("context");
  const fmt = useFormat();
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
      setError(caught instanceof ApiError ? caught.message : t("couldNotSaveHousehold"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mb-6">
      <CardHeader
        title={t("householdTitle")}
        description={t("householdDescription")}
        actions={
          <Button variant="primary" size="sm" onClick={save} disabled={busy}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            {t("save")}
          </Button>
        }
      />
      <CardBody className="space-y-4">
        {error ? <p className="text-[12px] text-danger">{error}</p> : null}
        {saved ? <p className="text-[12px] text-accent">{t("saved")}</p> : null}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label={t("householdName")}>
            <Input value={form.name} onChange={(event) => set("name", event.target.value)} placeholder={t("householdNamePlaceholder")} />
          </Field>
          <Field label={t("country")}>
            <Input value={form.country} onChange={(event) => set("country", event.target.value)} placeholder={t("countryPlaceholder")} />
          </Field>
          <Field label={t("city")}>
            <Input value={form.city} onChange={(event) => set("city", event.target.value)} placeholder={t("cityPlaceholder")} />
          </Field>
          <Field label={t("baseCurrency")}>
            <Input
              value={form.baseCurrency}
              onChange={(event) => set("baseCurrency", event.target.value.toUpperCase())}
              maxLength={3}
              placeholder="EUR"
            />
          </Field>
          <Field label={t("taxYearStarts")} hint={t("taxYearStartsHint")}>
            <Select value={form.taxYearStartMonth} onChange={(event) => set("taxYearStartMonth", event.target.value)}>
              {MONTHS.map((month) => (
                <option key={month} value={month}>
                  {fmt.monthName(month)}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("householdSize")}>
              <Input
                type="number"
                min={0}
                value={form.householdSize}
                onChange={(event) => set("householdSize", event.target.value)}
              />
            </Field>
            <Field label={t("dependants")}>
              <Input
                type="number"
                min={0}
                value={form.dependants}
                onChange={(event) => set("dependants", event.target.value)}
              />
            </Field>
          </div>

          <Field label={t("housing")}>
            <Select value={form.housingTenure} onChange={(event) => set("housingTenure", event.target.value)}>
              <option value="">{t("notSet")}</option>
              <option value="own">{t("housing.own")}</option>
              <option value="rent">{t("housing.rent")}</option>
              <option value="family">{t("housing.family")}</option>
              <option value="other">{t("other")}</option>
            </Select>
          </Field>
          <Field label={t("monthlyHousingCost")} hint={t("monthlyHousingCostHint")}>
            <Input
              type="number"
              min={0}
              step="0.01"
              value={form.monthlyHousingCost}
              onChange={(event) => set("monthlyHousingCost", event.target.value)}
              placeholder="800.00"
            />
          </Field>
          <Field label={t("mortgageRate")}>
            <Input
              type="number"
              min={0}
              step="0.01"
              value={form.mortgageRatePct}
              onChange={(event) => set("mortgageRatePct", event.target.value)}
              placeholder="3.40"
            />
          </Field>
          <Field label={t("mortgageEnds")}>
            <Input
              type="date"
              value={form.mortgageEndDate}
              onChange={(event) => set("mortgageEndDate", event.target.value)}
            />
          </Field>
          <Field label={t("emergencyFundTarget")} hint={t("emergencyFundTargetHint")}>
            <Input
              type="number"
              min={0}
              value={form.emergencyFundTargetMonths}
              onChange={(event) => set("emergencyFundTargetMonths", event.target.value)}
              placeholder="6"
            />
          </Field>
          <Field label={t("savingsRateTarget")}>
            <Input
              type="number"
              min={0}
              max={100}
              value={form.savingsRateTargetPct}
              onChange={(event) => set("savingsRateTargetPct", event.target.value)}
              placeholder="20"
            />
          </Field>
          <Field label={t("riskTolerance")}>
            <Select value={form.riskTolerance} onChange={(event) => set("riskTolerance", event.target.value)}>
              <option value="">{t("notSet")}</option>
              <option value="conservative">{t("risk.conservative")}</option>
              <option value="balanced">{t("risk.balanced")}</option>
              <option value="aggressive">{t("risk.aggressive")}</option>
            </Select>
          </Field>
          <Field label={t("vehicles")}>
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
            <span className="text-[12px] font-medium uppercase tracking-wider text-faint">{t("goals")}</span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setGoals((current) => [...current, { label: "", target: "", dueDate: "" }])}
            >
              <Plus className="h-3.5 w-3.5" />
              {t("addGoal")}
            </Button>
          </div>
          {goals.length === 0 ? (
            <p className="text-[12px] text-faint">{t("noGoals")}</p>
          ) : (
            <ul className="space-y-2">
              {goals.map((goal, index) => (
                <li key={index} className="flex flex-wrap items-end gap-2">
                  <div className="min-w-[160px] flex-1">
                    <Input
                      value={goal.label}
                      placeholder={t("goalPlaceholder")}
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
                    placeholder={t("goalTarget")}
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
                    title={t("removeGoal")}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <Field label={t("notes")} hint={t("householdNotesHint")}>
          <Textarea
            value={form.notes}
            onChange={(event) => set("notes", event.target.value)}
            className="min-h-20"
            placeholder={t("householdNotesPlaceholder")}
          />
        </Field>
      </CardBody>
    </Card>
  );
}
