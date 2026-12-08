"use client";

import { useCallback, useState, type ReactNode } from "react";
import { AlertTriangle, Loader2, Sparkles, X } from "lucide-react";
import { Button, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { ApiError, postJson } from "@/lib/client";
import { formatTokens, formatUsd } from "@/lib/ai/format";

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
        input.onError(caught instanceof ApiError ? caught.message : "Could not estimate the model call");
      } finally {
        setChecking(false);
      }
    },
    [],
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
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[12px]">
      <dt className="text-faint">Endpoint</dt>
      <dd className="text-ink">{info.endpoint}</dd>
      <dt className="text-faint">Model</dt>
      <dd className="font-mono text-ink">{info.models.join(", ")}</dd>
      <dt className="text-faint">Calls</dt>
      <dd className="text-ink">{info.calls}</dd>
      <dt className="text-faint">Tokens</dt>
      <dd className="text-ink">
        ≈ {formatTokens(estimate.promptTokens)} in, up to {formatTokens(estimate.maxCompletionTokens)} out
      </dd>
      <dt className="text-faint">Cost</dt>
      <dd className="text-ink">
        {estimate.costUsd === null
          ? "Unknown: no pricing for this model or endpoint, so only tokens are shown"
          : `at most ${formatUsd(estimate.costUsd)}`}
      </dd>
      {budget.capUsd !== null ? (
        <>
          <dt className="text-faint">This month</dt>
          <dd className="text-ink">
            {formatUsd(budget.spentUsd)} of the {formatUsd(budget.capUsd)} cap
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
  return (
    <details className="rounded-lg border border-line bg-panel2/30">
      <summary className="cursor-pointer px-3 py-2 text-[12px] text-muted">
        What will be sent to the model
        <span className="ml-2 text-faint">
          {redaction
            ? replaced > 0
              ? `redaction on: ${redaction.IBAN} IBAN, ${redaction.ACCOUNT} account number, ${redaction.NAME} name values replaced`
              : "redaction on: nothing to replace"
            : "redaction off"}
        </span>
      </summary>
      <div className="max-h-80 space-y-3 overflow-auto border-t border-line px-3 py-2">
        {info.requests.map((request, index) => (
          <div key={index}>
            <div className="mb-1 font-mono text-[10.5px] text-faint">
              {info.requests.length > 1 ? `Request ${index + 1} of ${info.requests.length} · ` : ""}POST {request.url}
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
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Model call estimate"
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel();
      }}
    >
      <Card className="w-full max-w-lg">
        <CardHeader
          title="Before calling the model"
          description="Estimated from the exact request: about four characters per token, and the model's answer capped at its token limit. A repair retry, if the answer is invalid, can add one more call."
          actions={
            <Button variant="ghost" size="sm" onClick={onCancel} title="Cancel">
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
              Cancel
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
