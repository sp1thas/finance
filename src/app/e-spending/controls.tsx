"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input } from "@/components/ui/primitives";
import { ApiError, patchJson } from "@/lib/client";
import { useT } from "@/lib/i18n/client";

export function ItemToggle({
  transactionId,
  counted,
  overridden,
}: {
  transactionId: string;
  counted: boolean;
  overridden: boolean;
}) {
  const router = useRouter();
  const t = useT("espending");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (choice: "include" | "exclude" | "auto") => {
    setBusy(true);
    setError(null);
    try {
      await patchJson("/api/espending", { scope: "item", transactionId, choice });
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("couldNotSave"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex items-center gap-2 print:hidden">
      {overridden ? (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => send("auto")}>
          {t("reset")}
        </Button>
      ) : (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => send(counted ? "exclude" : "include")}>
          {counted ? t("leaveOut") : t("countIt")}
        </Button>
      )}
      {error ? <span className="text-[12px] text-danger">{error}</span> : null}
    </span>
  );
}

export function PersonSettings({
  person,
  taxableIncomeCents,
  exempt,
}: {
  person: string;
  taxableIncomeCents: number | null;
  exempt: boolean;
}) {
  const router = useRouter();
  const t = useT("espending");
  const [income, setIncome] = useState(taxableIncomeCents === null ? "" : (taxableIncomeCents / 100).toFixed(2));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (patch: { taxableIncomeCents?: number | null; exempt?: boolean }) => {
    setBusy(true);
    setError(null);
    try {
      await patchJson("/api/espending", { scope: "person", person, ...patch });
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("couldNotSave"));
    } finally {
      setBusy(false);
    }
  };

  const saveIncome = () => {
    if (!income.trim()) return save({ taxableIncomeCents: null });
    const amount = Number(income);
    if (!Number.isFinite(amount) || amount < 0) {
      setError(t("enterPositive"));
      return;
    }
    return save({ taxableIncomeCents: Math.round(amount * 100) });
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <label className="flex items-center gap-2 text-[12px] text-muted">
        {t("taxableIncome")}
        <Input
          className="w-36"
          inputMode="decimal"
          value={income}
          placeholder={t("fromContext")}
          onChange={(event) => setIncome(event.target.value)}
        />
      </label>
      <Button size="sm" variant="secondary" disabled={busy} onClick={saveIncome}>
        {t("save")}
      </Button>
      <label className="flex items-center gap-2 text-[12px] text-muted">
        <input type="checkbox" checked={exempt} disabled={busy} onChange={(event) => save({ exempt: event.target.checked })} />
        {t("exemptLabel")}
      </label>
      {error ? <span className="text-[12px] text-danger">{error}</span> : null}
    </div>
  );
}
