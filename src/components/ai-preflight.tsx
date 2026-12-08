"use client";

import { useCallback, useState, type ReactNode } from "react";
import { AlertTriangle, Loader2, Sparkles, X } from "lucide-react";
import { Button, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { ApiError, postJson } from "@/lib/client";
import { formatTokens, formatUsd } from "@/lib/ai/format";
import { useT } from "@/lib/i18n/client";

/** Mirrors `Preflight` in src/lib/ai/preflight.ts. */
export type PreflightInfo = {
  endpoint: string;
  models: string[];
  calls: number;
  estimate: { promptTokens: number; maxCompletionTokens: number; costUsd: number | null };
  pricingKnown: boolean;
  budget: { capUsd: number | null; spentUsd: number; blocked: boolean; message: string };
  requests: { url: string; body: { messages: { role: string; content: string }[] } & Record<string, unknown> }[];
  redaction: { IBAN: number; ACCOUNT: number; NAME: number } | null;
};

/** Every model request is a POST; shown verbatim, like the URL. */
const HTTP_METHOD = "POST";

type Pending = { label: string; info: PreflightInfo; onRun: () => void };

/**
 * Shows what a model call will cost before it is made. `ask` sends the same
 * request with `dryRun: true`, the route answers with the estimate built from
 * the exact requests it would send, and the owner confirms or cancels. When the
 * action would make no model call at all (rules covered everything), it runs
 * straight away.
 */
export function useAiPreflight() {
  const [pending, setPending] = useState<Pending | null>(null);
  const [checking, setChecking] = useState(false);
  const t = useT("importer");

  const ask = useCallback(
    async (input: {
      url: string;
      body: Record<string, unknown>;
      label: string;
      onRun: () => void;
      onError: (message: string) => void;
    }) => {
      setChecking(true);
      try {
        const response = await postJson<{ preflight: PreflightInfo }>(input.url, { ...input.body, dryRun: true });
        if (response.preflight.calls === 0) {
          input.onRun();
          return;
        }
        setPending({ label: input.label, info: response.preflight, onRun: input.onRun });
      } catch (caught) {
        input.onError(caught instanceof ApiError ? caught.message : t("preflight.estimateFailed"));
      } finally {
        setChecking(false);
      }
    },
    [t],
  );

  const panel: ReactNode = pending ? (
    <PreflightDialog
      pending={pending}
      onCancel={() => setPending(null)}
      onRun={() => {
        const run = pending.onRun;
        setPending(null);
        run();
      }}
    />
  ) : null;

  return { ask, panel, checking };
}

export function PreflightSummary({ info }: { info: PreflightInfo }) {
  const { estimate, budget } = info;
  const t = useT("importer");
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[12px]">
      <dt className="text-faint">{t("preflight.endpoint")}</dt>
      <dd className="text-ink">{info.endpoint}</dd>
      <dt className="text-faint">{t("preflight.model")}</dt>
      <dd className="font-mono text-ink">{info.models.join(", ")}</dd>
      <dt className="text-faint">{t("preflight.calls")}</dt>
      <dd className="text-ink">{info.calls}</dd>
      <dt className="text-faint">{t("preflight.tokens")}</dt>
      <dd className="text-ink">
        {t("preflight.tokensValue", {
          input: formatTokens(estimate.promptTokens),
          output: formatTokens(estimate.maxCompletionTokens),
        })}
      </dd>
      <dt className="text-faint">{t("preflight.cost")}</dt>
      <dd className="text-ink">
        {estimate.costUsd === null
          ? t("preflight.costUnknown")
          : t("preflight.costAtMost", { cost: formatUsd(estimate.costUsd) })}
      </dd>
      {budget.capUsd !== null ? (
        <>
          <dt className="text-faint">{t("preflight.thisMonth")}</dt>
          <dd className="text-ink">
            {t("preflight.ofCap", { spent: formatUsd(budget.spentUsd), cap: formatUsd(budget.capUsd) })}
          </dd>
        </>
      ) : null}
    </dl>
  );
}

/**
 * Exactly what will be sent, request by request: the URL and the JSON body as
 * the server built it (the same object it then sends). Shown pretty-printed.
 */
export function PayloadPreview({ info }: { info: PreflightInfo }) {
  const redaction = info.redaction;
  const replaced = redaction ? redaction.IBAN + redaction.ACCOUNT + redaction.NAME : 0;
  const t = useT("importer");
  return (
    <details className="rounded-lg border border-line bg-panel2/30">
      <summary className="cursor-pointer px-3 py-2 text-[12px] text-muted">
        {t("preflight.whatIsSent")}
        <span className="ml-2 text-faint">
          {redaction
            ? replaced > 0
              ? t("preflight.redactionCounts", {
                  iban: redaction.IBAN,
                  account: redaction.ACCOUNT,
                  name: redaction.NAME,
                })
              : t("preflight.redactionNothing")
            : t("preflight.redactionOff")}
        </span>
      </summary>
      <div className="max-h-80 space-y-3 overflow-auto border-t border-line px-3 py-2">
        {info.requests.map((request, index) => (
          <div key={index}>
            <div className="mb-1 font-mono text-[10.5px] text-faint">
              {info.requests.length > 1
                ? t("preflight.requestOf", { index: index + 1, total: info.requests.length })
                : ""}
              {HTTP_METHOD} {request.url}
            </div>
            <pre className="whitespace-pre-wrap break-all font-mono text-[10.5px] leading-relaxed text-muted">
              {JSON.stringify(request.body, null, 2)}
            </pre>
          </div>
        ))}
      </div>
    </details>
  );
}

function PreflightDialog({ pending, onCancel, onRun }: { pending: Pending; onCancel: () => void; onRun: () => void }) {
  const { info } = pending;
  const t = useT("importer");
  const tc = useT("common");
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t("preflight.dialogLabel")}
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel();
      }}
    >
      <Card className="w-full max-w-lg">
        <CardHeader
          title={t("preflight.title")}
          description={t("preflight.description")}
          actions={
            <Button variant="ghost" size="sm" onClick={onCancel} title={tc("cancel")}>
              <X className="h-4 w-4" />
            </Button>
          }
        />
        <CardBody className="space-y-4">
          <PreflightSummary info={info} />
          <PayloadPreview info={info} />
          {info.budget.blocked ? (
            <div className="flex items-start gap-2 rounded-lg border border-warn/25 bg-warn-dim/40 px-3 py-2 text-[12px] text-warn">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{info.budget.message}</span>
            </div>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onCancel}>
              {tc("cancel")}
            </Button>
            <Button variant="primary" onClick={onRun} disabled={info.budget.blocked} autoFocus>
              <Sparkles className="h-4 w-4" />
              {pending.label}
            </Button>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}

export function PreflightSpinner({ show }: { show: boolean }) {
  return show ? <Loader2 className="h-3.5 w-3.5 animate-spin text-faint" /> : null;
}
