"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, Check, Loader2, Sparkles, Unlink, X } from "lucide-react";
import { Badge, Button, Card, CardBody, CardHeader, EmptyState } from "@/components/ui/primitives";
import { ApiError, deleteJson, postJson } from "@/lib/client";
import { cn } from "@/lib/cn";
import { useFormat, useT } from "@/lib/i18n/client";
import type { Translator } from "@/lib/i18n/translate";

export type Leg = {
  id: string;
  accountId: string;
  accountLabel: string;
  postedAt: string;
  amountCents: number;
  currency: string;
  description: string;
  vendor: string | null;
};

export type Suggestion = {
  debit: Leg;
  credit: Leg;
  score: number;
  reasons: string[];
};

export type Confirmed = {
  id: string;
  score: number;
  method: string;
  createdAt: string;
  debit: Leg;
  credit: Leg;
};

export function TransfersList({
  suggestions,
  confirmed,
}: {
  suggestions: Suggestion[];
  confirmed: Confirmed[];
}) {
  const router = useRouter();
  const t = useT("transfers");
  const tc = useT("common");
  const fmt = useFormat();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const run = async (key: string, action: () => Promise<unknown>, message: string) => {
    setBusy(key);
    setError(null);
    try {
      await action();
      setToast(message);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : tc("somethingWentWrong"));
    } finally {
      setBusy(null);
    }
  };

  const confirm = (suggestion: Suggestion) =>
    run(
      `confirm-${suggestion.debit.id}`,
      () =>
        postJson("/api/transfers", {
          debitId: suggestion.debit.id,
          creditId: suggestion.credit.id,
          score: suggestion.score,
          method: "suggested",
        }),
      t("matchedToast", { amount: fmt.money(Math.abs(suggestion.debit.amountCents), suggestion.debit.currency) }),
    );

  const dismiss = (suggestion: Suggestion) =>
    run(
      `dismiss-${suggestion.debit.id}`,
      () =>
        postJson("/api/transfers/dismiss", {
          debitId: suggestion.debit.id,
          creditId: suggestion.credit.id,
        }),
      t("dismissedToast"),
    );

  const confirmAll = () =>
    run(
      "auto",
      () => postJson<{ confirmed: number }>("/api/transfers/auto", {}),
      t("confirmedAllToast"),
    );

  const unlink = (transfer: Confirmed) =>
    run(`unlink-${transfer.id}`, () => deleteJson(`/api/transfers/${transfer.id}`), t("unlinkedToast"));

  const highConfidence = suggestions.filter((suggestion) => suggestion.score >= 80).length;

  return (
    <div className="space-y-4">
      {error ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-danger/30 bg-danger-dim/50 px-4 py-2 text-[12px] text-danger">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label={tc("close")}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}
      {toast ? (
        <div className="rounded-lg border border-accent/25 bg-accent-dim/50 px-4 py-2 text-[12px] text-accent">
          {toast}
        </div>
      ) : null}

      <Card>
        <CardHeader
          title={t("possibleTitle", { count: suggestions.length })}
          description={t("possibleDescription")}
          actions={
            highConfidence > 0 ? (
              <Button size="sm" variant="primary" onClick={confirmAll} disabled={busy !== null}>
                {busy === "auto" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                {t("confirmHighConfidence", { count: highConfidence })}
              </Button>
            ) : null
          }
        />
        {suggestions.length === 0 ? (
          <CardBody>
            <EmptyState
              title={t("emptyTitle")}
              description={t("emptyDescription")}
            />
          </CardBody>
        ) : (
          <ul className="divide-y divide-line">
            {suggestions.map((suggestion) => {
              const key = `confirm-${suggestion.debit.id}`;
              return (
                <li key={`${suggestion.debit.id}-${suggestion.credit.id}`} className="px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Badge tone={suggestion.score >= 80 ? "accent" : "warn"}>{suggestion.score}%</Badge>
                      <span className="text-[13px] text-ink tnum">
                        {fmt.money(Math.abs(suggestion.debit.amountCents), suggestion.debit.currency)}
                      </span>
                      <span className="text-[11px] text-faint">
                        {fmt.date(suggestion.debit.postedAt)} → {fmt.date(suggestion.credit.postedAt)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => void confirm(suggestion)}
                        disabled={busy !== null}
                      >
                        {busy === key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                        {tc("confirm")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void dismiss(suggestion)}
                        disabled={busy !== null}
                      >
                        {t("notATransfer")}
                      </Button>
                    </div>
                  </div>

                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <LegRow leg={suggestion.debit} direction="out" t={t} />
                    <LegRow leg={suggestion.credit} direction="in" t={t} />
                  </div>

                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {suggestion.reasons.map((reason) => (
                      <span
                        key={reason}
                        className="rounded-full border border-line bg-panel2/60 px-2 py-0.5 text-[10px] text-faint"
                      >
                        {reasonLabel(t, reason)}
                      </span>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader
          title={t("confirmedTitle", { count: confirmed.length })}
          description={t("confirmedDescription")}
        />
        {confirmed.length === 0 ? (
          <CardBody>
            <p className="py-4 text-center text-[13px] text-muted">
              {t("confirmedEmpty")}
            </p>
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-[12px]">
              <thead className="border-b border-line bg-panel2/50 text-[10px] uppercase tracking-wider text-faint">
                <tr>
                  <th className="px-5 py-2 font-medium">{tc("date")}</th>
                  <th className="px-3 py-2 font-medium">{t("outOf")}</th>
                  <th className="px-3 py-2 font-medium">{t("into")}</th>
                  <th className="px-3 py-2 text-right font-medium">{tc("amount")}</th>
                  <th className="px-3 py-2 font-medium">{t("matchedBy")}</th>
                  <th className="px-5 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {confirmed.map((transfer) => (
                  <tr key={transfer.id} className="group hover:bg-panel2/40">
                    <td className="whitespace-nowrap px-5 py-2 text-muted tnum">
                      {fmt.date(transfer.debit.postedAt)}
                    </td>
                    <td className="px-3 py-2">
                      <div className="truncate text-ink">{transfer.debit.accountLabel}</div>
                      <div className="truncate text-[10px] text-faint">{transfer.debit.description}</div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="truncate text-ink">{transfer.credit.accountLabel}</div>
                      <div className="truncate text-[10px] text-faint">{transfer.credit.description}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right text-ink tnum">
                      {fmt.money(Math.abs(transfer.debit.amountCents), transfer.debit.currency)}
                    </td>
                    <td className="px-3 py-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-faint">
                        {transfer.method === "suggested" ? <Sparkles className="h-3 w-3" /> : <ArrowLeftRight className="h-3 w-3" />}
                        {methodLabel(t, transfer.method)}
                      </span>
                    </td>
                    <td className="px-5 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => void unlink(transfer)}
                        disabled={busy !== null}
                        className="text-faint opacity-0 transition-opacity hover:text-danger group-hover:opacity-100"
                        title={t("unlink")}
                      >
                        {busy === `unlink-${transfer.id}` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Unlink className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <p className="px-1 text-[11px] leading-relaxed text-faint">
        {t("footer", { count: suggestions.length })}
      </p>
    </div>
  );
}

function LegRow({ leg, direction, t }: { leg: Leg; direction: "out" | "in"; t: Translator<"transfers"> }) {
  const fmt = useFormat();
  return (
    <div className="rounded-lg border border-line bg-panel2/40 px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] uppercase tracking-wider text-faint">{direction === "out" ? t("outOf") : t("into")}</span>
        <span
          className={cn(
            "text-[12px] tnum",
            direction === "out" ? "text-ink" : "text-accent",
          )}
        >
          {fmt.money(leg.amountCents, leg.currency)}
        </span>
      </div>
      <div className="mt-1 truncate text-[12px] text-ink">{leg.accountLabel}</div>
      <div className="truncate text-[11px] text-faint">{leg.description}</div>
    </div>
  );
}

/** Match reasons come from src/lib/transfers/match.ts in English; shown translated, unknown ones verbatim. */
function reasonLabel(t: Translator<"transfers">, reason: string): string {
  const known: Record<string, string> = {
    "same amount": t("reason.sameAmount"),
    "same day": t("reason.sameDay"),
    "one day apart": t("reason.oneDayApart"),
    "outflow reads as a transfer": t("reason.outflowWording"),
    "inflow reads as a transfer": t("reason.inflowWording"),
    "no transfer wording, matched on amount and date": t("reason.noWording"),
  };
  if (known[reason]) return known[reason];
  const days = /^(\d+) days apart$/.exec(reason);
  return days ? t("reason.daysApart", { count: Number(days[1]) }) : reason;
}

function methodLabel(t: Translator<"transfers">, method: string): string {
  if (method === "suggested") return t("method.suggested");
  if (method === "manual") return t("method.manual");
  return method;
}
