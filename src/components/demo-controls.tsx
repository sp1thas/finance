"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { ApiError, deleteJson, postJson } from "@/lib/client";
import { useT } from "@/lib/i18n/client";

/**
 * "Load demo data" when there is none, "Remove demo data" (with a confirm
 * step) when there is. Both refresh the server components afterwards.
 */
export function DemoControls({
  loaded,
  size = "sm",
  afterLoad,
}: {
  loaded: boolean;
  size?: "sm" | "md";
  /** Where to go once the demo is loaded; stays on the page when omitted. */
  afterLoad?: string;
}) {
  const router = useRouter();
  const t = useT("overview");
  const tc = useT("common");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>, next?: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setConfirming(false);
      if (next) router.push(next);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : tc("somethingWentWrong"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {!loaded ? (
        <Button size={size} variant="subtle" disabled={busy} onClick={() => run(() => postJson("/api/demo", {}), afterLoad)}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          {t("loadDemo")}
        </Button>
      ) : confirming ? (
        <>
          <span className="text-[12px] text-muted">{t("confirmRemoveDemo")}</span>
          <Button size={size} variant="danger" disabled={busy} onClick={() => run(() => deleteJson("/api/demo"))}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            {t("yesRemove")}
          </Button>
          <Button size={size} variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
            {tc("cancel")}
          </Button>
        </>
      ) : (
        <Button size={size} variant="secondary" disabled={busy} onClick={() => setConfirming(true)}>
          <Trash2 className="h-3.5 w-3.5" />
          {t("removeDemo")}
        </Button>
      )}
      {error ? <span className="text-[12px] text-danger">{error}</span> : null}
    </div>
  );
}
