"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { ApiError, deleteJson } from "@/lib/client";
import { plural } from "@/lib/format";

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
        result.restored > 0 ? `${plural(result.restored, "row")} restored from overlapping statements` : null,
        result.releasedTransferLegs > 0 ? `${plural(result.releasedTransferLegs, "transfer leg")} released` : null,
      ].filter(Boolean);
      if (notes.length > 0) setMessage(notes.join(" · "));
      router.refresh();
    } catch (caught) {
      setMessage(caught instanceof ApiError ? caught.message : "Could not delete the statement");
    } finally {
      setBusy(false);
    }
  };

  if (!confirming) {
    return (
      <div className="flex items-center gap-2">
        {message ? <span className="text-[12px] text-faint">{message}</span> : null}
        <Button size="sm" variant="ghost" onClick={() => setConfirming(true)} aria-label={`Delete ${filename}`}>
          <Trash2 className="h-3.5 w-3.5" />
          Delete
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-[12px] text-muted">
        Delete {filename} and its {plural(transactionCount, "transaction")}? Categories, approvals and transfer pairs on
        those rows go too.
      </span>
      <Button size="sm" variant="danger" onClick={remove} disabled={busy}>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
        Yes, delete
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>
        Cancel
      </Button>
    </div>
  );
}
