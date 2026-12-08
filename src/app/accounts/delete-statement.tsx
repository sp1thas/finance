"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { ApiError, deleteJson } from "@/lib/client";
import { useT } from "@/lib/i18n/client";

type Deletion = { deleted: number; restored: number; releasedTransferLegs: number };

/** Import undo for one statement, with a confirm step naming what goes. */
export function DeleteStatementButton({
  statementId,
  filename,
  transactionCount,
}: {
  statementId: string;
  filename: string;
  transactionCount: number;
}) {
  const router = useRouter();
  const t = useT("accounts");
  const tc = useT("common");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const remove = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await deleteJson<Deletion>(`/api/statements/${statementId}`);
      setConfirming(false);
      const notes = [
        result.restored > 0 ? t("rowsRestored", { count: result.restored }) : null,
        result.releasedTransferLegs > 0 ? t("legsReleased", { count: result.releasedTransferLegs }) : null,
      ].filter(Boolean);
      if (notes.length > 0) setMessage(notes.join(" · "));
      router.refresh();
    } catch (caught) {
      setMessage(caught instanceof ApiError ? caught.message : t("deleteFailed"));
    } finally {
      setBusy(false);
    }
  };

  if (!confirming) {
    return (
      <div className="flex items-center gap-2">
        {message ? <span className="text-[12px] text-faint">{message}</span> : null}
        <Button size="sm" variant="ghost" onClick={() => setConfirming(true)} aria-label={t("deleteAria", { filename })}>
          <Trash2 className="h-3.5 w-3.5" />
          {tc("delete")}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-[12px] text-muted">
        {t("deleteConfirm", { filename, count: transactionCount })}
      </span>
      <Button size="sm" variant="danger" onClick={remove} disabled={busy}>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
        {t("yesDelete")}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>
        {tc("cancel")}
      </Button>
    </div>
  );
}
