"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, Sparkles, Wand2, X } from "lucide-react";
import { Badge, Button, Textarea } from "@/components/ui/primitives";
import { ApiError, postJson } from "@/lib/client";
import { useAiPreflight } from "@/components/ai-preflight";
import { useT } from "@/lib/i18n/client";
export type Proposal = {
  promptText: string;
  matcher: unknown;
  rationale: string;
  categoryPath: string;
  source: string;
};

type Test = { matched: number; total: number; conflicts: number };

/** The "widen this decision" prompt, shared by every place a category changes. */
export function ProposalBar({
  proposal,
  onDismiss,
  onSaved,
}: {
  proposal: Proposal;
  onDismiss: () => void;
  onSaved?: (applied: number) => void;
}) {
  const t = useT("review");
  const [prompt, setPrompt] = useState(proposal.promptText);
  const [test, setTest] = useState<Test | null>(null);
  const [apply, setApply] = useState(true);
  const [busy, setBusy] = useState(false);
  const [improving, setImproving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preflight = useAiPreflight();

  useEffect(() => {
    let cancelled = false;
    postJson<{ test: Test }>("/api/rules/test", {
      matcher: proposal.matcher,
      categoryPath: proposal.categoryPath,
    })
      .then((response) => {
        if (!cancelled) setTest(response.test);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [proposal]);

  const improve = useCallback(async () => {
    setImproving(true);
    setError(null);
    try {
      const response = await postJson<{ prompt: string }>("/api/rules/improve", {
        prompt,
        categoryPath: proposal.categoryPath,
      });
      setPrompt(response.prompt);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("errorImprove"));
    } finally {
      setImproving(false);
    }
  }, [prompt, proposal.categoryPath, t]);

  const save = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await postJson<{ applied: number }>("/api/rules", {
        promptText: prompt,
        matcher: proposal.matcher,
        categoryPath: proposal.categoryPath,
        status: "approved",
        provenance: proposal.source === "ai" ? "ai" : "from-transaction",
        applyToExisting: apply,
      });
      onSaved?.(response.applied);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("errorSaveRule"));
    } finally {
      setBusy(false);
    }
  }, [apply, onSaved, prompt, proposal, t]);

  return (
    <div className="rounded-xl border border-accent/25 bg-accent-dim/20 px-4 py-3">
      {preflight.panel}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 text-[12px] font-medium text-accent">
          <Sparkles className="h-3.5 w-3.5" />
          {t("barTitle")}
          <Badge tone="accent">{proposal.categoryPath.split(":").slice(-1)[0]}</Badge>
        </div>
        <button type="button" onClick={onDismiss} className="text-faint hover:text-ink" aria-label={t("notNow")}>
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <Textarea
        value={prompt}
        onChange={(event) => setPrompt(event.target.value)}
        className="mt-2 min-h-14 border-line bg-panel text-[12px]"
      />

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] text-muted">
          {test ? (
            <>
              {t.rich("barMatches", { matched: <span className="text-ink tnum">{test.matched}</span>, total: test.total })}
              {test.conflicts > 0 ? (
                <span className="text-warn">{t("barConflicts", { count: test.conflicts })}</span>
              ) : (
                <span className="text-accent">{t("barClean")}</span>
              )}
            </>
          ) : (
            t("barTesting")
          )}
          {test && test.matched > 0 ? (
            <label className="ml-3 inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={apply}
                onChange={(event) => setApply(event.target.checked)}
                className="h-3 w-3 accent-accent"
              />
              {t("barApplyExisting", { count: test.matched })}
            </label>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              void preflight.ask({
                url: "/api/rules/improve",
                body: { prompt, categoryPath: proposal.categoryPath },
                label: t("improvePrompt"),
                onRun: () => void improve(),
                onError: setError,
              })
            }
            disabled={improving || busy || preflight.checking}
            title={t("improveTitle")}
          >
            {improving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
            {t("improve")}
          </Button>
          <Button size="sm" variant="ghost" onClick={onDismiss}>
            {t("notNow")}
          </Button>
          <Button size="sm" variant="primary" onClick={save} disabled={busy}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            {t("saveRule")}
          </Button>
        </div>
      </div>
      {error ? <p className="mt-1 text-[11px] text-danger">{error}</p> : null}
      {test && test.conflicts > 0 ? (
        <p className="mt-1 text-[11px] text-warn">
          {t("barConflictNote", { count: test.conflicts })}
        </p>
      ) : null}
    </div>
  );
}
