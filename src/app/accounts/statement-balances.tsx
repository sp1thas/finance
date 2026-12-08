"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, Pencil } from "lucide-react";
import { Button, Input } from "@/components/ui/primitives";
import { ApiError, patchJson } from "@/lib/client";
import { centsToInput, parseCentsInput } from "@/lib/format";
import { useFormat, useT } from "@/lib/i18n/client";

type Balances = { openingCents: number | null; closingCents: number | null; source: string | null };

/** Opening and closing balance of one statement: shown, and editable inline. */
export function StatementBalancesEditor({
  statementId,
  initial,
  currency,
  startOpen = false,
}: {
  statementId: string;
  initial: Balances;
  currency: string;
  startOpen?: boolean;
}) {
  const router = useRouter();
  const t = useT("accounts");
  const tc = useT("common");
  const fmt = useFormat();
  const [balances, setBalances] = useState<Balances>(initial);
  const [editing, setEditing] = useState(startOpen);
  const [opening, setOpening] = useState(centsToInput(initial.openingCents));
  const [closing, setClosing] = useState(centsToInput(initial.closingCents));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const openingCents = parseCentsInput(opening);
    const closingCents = parseCentsInput(closing);
    if (openingCents === undefined || closingCents === undefined) {
      setError(t("amountFormatError"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = await patchJson<Balances>(`/api/statements/${statementId}`, { openingCents, closingCents });
      setBalances(saved);
      setEditing(false);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("saveBalancesFailed"));
    } finally {
      setBusy(false);
    }
  };

  if (!editing) {
    const known = balances.openingCents !== null || balances.closingCents !== null;
    return (
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-faint tnum">
        {known ? (
          <span>
            {t("openingClosing", {
              opening: balances.openingCents === null ? "—" : fmt.money(balances.openingCents, currency),
              closing: balances.closingCents === null ? "—" : fmt.money(balances.closingCents, currency),
            })}
            {balances.source === "file" ? t("fromFile") : ""}
          </span>
        ) : (
          <span>{t("noBalances")}</span>
        )}
        <Button size="sm" variant="ghost" onClick={() => setEditing(true)} aria-label={t("editBalancesAria")}>
          <Pencil className="h-3.5 w-3.5" />
          {known ? t("editBalances") : t("addBalances")}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="text-[12px] text-faint">
        {t("openingBalance")}
        <Input
          className="mt-1 h-8 w-36"
          inputMode="decimal"
          value={opening}
          onChange={(event) => setOpening(event.target.value)}
          placeholder={t("amountPlaceholder")}
        />
      </label>
      <label className="text-[12px] text-faint">
        {t("closingBalance")}
        <Input
          className="mt-1 h-8 w-36"
          inputMode="decimal"
          value={closing}
          onChange={(event) => setClosing(event.target.value)}
          placeholder={t("amountPlaceholder")}
        />
      </label>
      <Button size="sm" variant="primary" onClick={save} disabled={busy}>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
        {tc("save")}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={busy}>
        {tc("cancel")}
      </Button>
      {error ? <span className="text-[12px] text-danger">{error}</span> : null}
    </div>
  );
}
