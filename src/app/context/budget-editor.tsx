"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Plus, Trash2 } from "lucide-react";
import { Badge, Button, Card, CardBody, CardHeader, Field, Input } from "@/components/ui/primitives";
import { CategoryPicker, type CategoryOption } from "@/components/category-picker";
import { ApiError, deleteJson, putJson } from "@/lib/client";
import { money, percent } from "@/lib/format";
import type { BudgetStatus } from "@/lib/context/budgets";

type BudgetRow = { categoryPath: string; label: string; monthlyCents: number };

export function BudgetEditor({
  budgets,
  categories,
  status,
  currency,
}: {
  budgets: BudgetRow[];
  categories: CategoryOption[];
  status: BudgetStatus;
  currency: string;
}) {
  const router = useRouter();
  const [drafts, setDrafts] = useState<Record<string, string>>(
    Object.fromEntries(budgets.map((budget) => [budget.categoryPath, (budget.monthlyCents / 100).toFixed(2)])),
  );
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const [newAmount, setNewAmount] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const statusFor = (path: string) => status.rows.find((row) => row.categoryPath === path);

  const saveRow = async (categoryPath: string) => {
    const value = drafts[categoryPath];
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount < 0) {
      setError("Give the cap a positive amount");
      return;
    }
    setBusy(categoryPath);
    setError(null);
    try {
      await putJson("/api/context", { categoryPath, monthlyCents: Math.round(amount * 100) });
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not save the cap");
    } finally {
      setBusy(null);
    }
  };

  const removeRow = async (categoryPath: string) => {
    setBusy(categoryPath);
    setError(null);
    try {
      await deleteJson("/api/context", { categoryPath });
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not remove the cap");
    } finally {
      setBusy(null);
    }
  };

  const add = async () => {
    if (!newCategory) {
      setError("Choose a category first");
      return;
    }
    const amount = Number(newAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Give the cap a positive amount");
      return;
    }
    setBusy("add");
    setError(null);
    try {
      await putJson("/api/context", { categoryPath: newCategory, monthlyCents: Math.round(amount * 100) });
      setNewCategory(null);
      setNewAmount("");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not add the cap");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="mb-6">
      <CardHeader
        title="Monthly caps"
        description={`Budgeted spend for ${status.month}. Each cap covers the category and everything below it.`}
        actions={
          <Badge tone={status.totalSpentCents > status.totalCapCents ? "warn" : "neutral"}>
            {money(status.totalSpentCents, currency)} / {money(status.totalCapCents, currency)}
          </Badge>
        }
      />
      <CardBody className="space-y-3">
        {error ? <p className="text-[12px] text-danger">{error}</p> : null}

        {budgets.length === 0 ? (
          <p className="text-[12px] text-faint">No caps yet. Add one below; it is compared against the month's actuals.</p>
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {budgets.map((budget) => {
              const progress = statusFor(budget.categoryPath);
              return (
                <li key={budget.categoryPath} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <div className="min-w-[220px] flex-1">
                    <div className="truncate text-[12px] text-ink">{budget.label}</div>
                    <div className="truncate text-[10px] text-faint">{budget.categoryPath}</div>
                  </div>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={drafts[budget.categoryPath] ?? ""}
                    onChange={(event) =>
                      setDrafts((current) => ({ ...current, [budget.categoryPath]: event.target.value }))
                    }
                    className="h-8 w-[110px] text-right text-[12px]"
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void saveRow(budget.categoryPath)}
                    disabled={busy !== null}
                  >
                    {busy === budget.categoryPath ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                    Save
                  </Button>
                  <div className="w-[150px] text-right text-[11px]">
                    {progress ? (
                      <>
                        <div className={progress.over ? "text-warn" : "text-ink"}>
                          {money(progress.spentCents, currency)} spent
                        </div>
                        <div className="text-faint">
                          {progress.over
                            ? `${money(Math.abs(progress.remainingCents), currency)} over`
                            : `${money(progress.remainingCents, currency)} left`}{" "}
                          · {percent(progress.usedPct)}
                        </div>
                      </>
                    ) : null}
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void removeRow(budget.categoryPath)}
                    disabled={busy !== null}
                    title="Remove cap"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-dashed border-line px-3 py-2">
          <Field label="Category" className="min-w-[240px] flex-1">
            <CategoryPicker
              categories={categories}
              value={newCategory}
              onChange={setNewCategory}
              placeholder="Search a category to cap"
            />
          </Field>
          <Field label="Monthly cap" className="w-[130px]">
            <Input
              type="number"
              min={0}
              step="0.01"
              value={newAmount}
              onChange={(event) => setNewAmount(event.target.value)}
              className="h-8 text-[12px]"
            />
          </Field>
          <Button size="sm" variant="primary" onClick={add} disabled={busy !== null}>
            {busy === "add" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            Add cap
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}
