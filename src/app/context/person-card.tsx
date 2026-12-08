"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { Badge, Button, Card, CardBody, CardHeader, Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { ApiError, patchJson } from "@/lib/client";
import { useT } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n/translate";

const EMPLOYMENT = ["employee", "self-employed", "freelance", "unemployed", "retired", "student"] as const;
const FREQUENCIES = ["monthly", "biweekly", "weekly", "irregular"] as const;

export type PersonView = {
  person: string;
  displayName: string | null;
  birthDate: string | null;
  employmentType: string | null;
  jobTitle: string | null;
  employer: string | null;
  employmentStartDate: string | null;
  netSalaryAnnualCents: number | null;
  variablePayAnnualCents: number | null;
  currency: string | null;
  payFrequency: string | null;
  taxResidency: string | null;
  dependants: number | null;
  retirementTargetAge: number | null;
  notes: string | null;
};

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
const text = (value: string) => (value.trim() ? value.trim() : null);

export function PersonCard({
  person,
  accountCount,
  currency,
  profile,
}: {
  person: string;
  accountCount: number;
  currency: string;
  profile: PersonView | null;
}) {
  const router = useRouter();
  const t = useT("context");
  const [form, setForm] = useState({
    displayName: profile?.displayName ?? "",
    birthDate: profile?.birthDate ?? "",
    employmentType: profile?.employmentType ?? "",
    jobTitle: profile?.jobTitle ?? "",
    employer: profile?.employer ?? "",
    employmentStartDate: profile?.employmentStartDate ?? "",
    netSalaryAnnual: centsToMajor(profile?.netSalaryAnnualCents ?? null),
    variablePayAnnual: centsToMajor(profile?.variablePayAnnualCents ?? null),
    payCurrency: profile?.currency ?? currency,
    payFrequency: profile?.payFrequency ?? "",
    taxResidency: profile?.taxResidency ?? "",
    dependants: profile?.dependants?.toString() ?? "",
    retirementTargetAge: profile?.retirementTargetAge?.toString() ?? "",
    notes: profile?.notes ?? "",
  });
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
        scope: "person",
        person,
        patch: {
          displayName: text(form.displayName),
          birthDate: text(form.birthDate),
          employmentType: form.employmentType || null,
          jobTitle: text(form.jobTitle),
          employer: text(form.employer),
          employmentStartDate: text(form.employmentStartDate),
          netSalaryAnnualCents: toCents(form.netSalaryAnnual),
          variablePayAnnualCents: toCents(form.variablePayAnnual),
          currency: form.payCurrency.trim().toUpperCase() || null,
          payFrequency: form.payFrequency || null,
          taxResidency: text(form.taxResidency),
          dependants: toInt(form.dependants),
          retirementTargetAge: toInt(form.retirementTargetAge),
          notes: text(form.notes),
        },
      });
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2000);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("couldNotSavePerson"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            {profile?.displayName || person}
            <Badge>{t("accountCount", { count: accountCount })}</Badge>
          </span>
        }
        description={profile?.jobTitle ? `${profile.jobTitle}${profile.employer ? ` · ${profile.employer}` : ""}` : t("personSlug", { person })}
        actions={
          <Button variant="primary" size="sm" onClick={save} disabled={busy}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            {t("save")}
          </Button>
        }
      />
      <CardBody className="space-y-3">
        {error ? <p className="text-[12px] text-danger">{error}</p> : null}
        {saved ? <p className="text-[12px] text-accent">{t("saved")}</p> : null}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label={t("displayName")}>
            <Input value={form.displayName} onChange={(event) => set("displayName", event.target.value)} placeholder={t("displayNamePlaceholder")} />
          </Field>
          <Field label={t("born")}>
            <Input type="date" value={form.birthDate} onChange={(event) => set("birthDate", event.target.value)} />
          </Field>
          <Field label={t("employment")}>
            <Select value={form.employmentType} onChange={(event) => set("employmentType", event.target.value)}>
              <option value="">{t("notSet")}</option>
              {EMPLOYMENT.map((value) => (
                <option key={value} value={value}>
                  {t(`employment.${value}` as MessageKey<"context">)}
                </option>
              ))}
              <option value="other">{t("other")}</option>
            </Select>
          </Field>
          <Field label={t("jobTitle")}>
            <Input value={form.jobTitle} onChange={(event) => set("jobTitle", event.target.value)} placeholder={t("jobTitlePlaceholder")} />
          </Field>
          <Field label={t("employer")}>
            <Input value={form.employer} onChange={(event) => set("employer", event.target.value)} placeholder={t("employerPlaceholder")} />
          </Field>
          <Field label={t("started")}>
            <Input type="date" value={form.employmentStartDate} onChange={(event) => set("employmentStartDate", event.target.value)} />
          </Field>
          <Field label={t("netSalary")}>
            <Input
              type="number"
              min={0}
              step="0.01"
              value={form.netSalaryAnnual}
              onChange={(event) => set("netSalaryAnnual", event.target.value)}
              placeholder="42000.00"
            />
          </Field>
          <Field label={t("currency")}>
            <Input
              value={form.payCurrency}
              maxLength={3}
              onChange={(event) => set("payCurrency", event.target.value.toUpperCase())}
            />
          </Field>
          <Field label={t("variablePay")} hint={t("variablePayHint")}>
            <Input
              type="number"
              min={0}
              step="0.01"
              value={form.variablePayAnnual}
              onChange={(event) => set("variablePayAnnual", event.target.value)}
            />
          </Field>
          <Field label={t("payFrequency")}>
            <Select value={form.payFrequency} onChange={(event) => set("payFrequency", event.target.value)}>
              <option value="">{t("notSet")}</option>
              {FREQUENCIES.map((value) => (
                <option key={value} value={value}>
                  {t(`frequency.${value}` as MessageKey<"context">)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("taxResidency")}>
            <Input value={form.taxResidency} onChange={(event) => set("taxResidency", event.target.value)} placeholder={t("taxResidencyPlaceholder")} />
          </Field>
          <Field label={t("dependants")}>
            <Input type="number" min={0} value={form.dependants} onChange={(event) => set("dependants", event.target.value)} />
          </Field>
          <Field label={t("retirementAge")}>
            <Input
              type="number"
              min={30}
              max={100}
              value={form.retirementTargetAge}
              onChange={(event) => set("retirementTargetAge", event.target.value)}
            />
          </Field>
        </div>

        <Field label={t("notes")}>
          <Textarea
            value={form.notes}
            onChange={(event) => set("notes", event.target.value)}
            className="min-h-16"
            placeholder={t("personNotesPlaceholder")}
          />
        </Field>
      </CardBody>
    </Card>
  );
}
