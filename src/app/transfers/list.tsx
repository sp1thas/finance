"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, Check, Loader2, Sparkles, Unlink, X } from "lucide-react";
import { Badge, Button, Card, CardBody, CardHeader, EmptyState } from "@/components/ui/primitives";
import { ApiError, deleteJson, postJson } from "@/lib/client";
import { cn } from "@/lib/cn";
import { displayDate, money, plural } from "@/lib/format";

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
      setError(caught instanceof ApiError ? caught.message : "Something went wrong");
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
      `Matched ${money(Math.abs(suggestion.debit.amountCents), suggestion.debit.currency)} between accounts`,
    );

  const dismiss = (suggestion: Suggestion) =>
    run(
      `dismiss-${suggestion.debit.id}`,
      () =>
        postJson("/api/transfers/dismiss", {
          debitId: suggestion.debit.id,
          creditId: suggestion.credit.id,
        }),
      "Not a transfer; it will stop being suggested",
    );

  const confirmAll = () =>
    run(
      "auto",
      () => postJson<{ confirmed: number }>("/api/transfers/auto", {}),
      "Confirmed the high-confidence pairs",
    );

  const unlink = (transfer: Confirmed) =>
    run(`unlink-${transfer.id}`, () => deleteJson(`/api/transfers/${transfer.id}`), "Transfer unlinked");

  const highConfidence = suggestions.filter((suggestion) => suggestion.score >= 80).length;

  return (
    <div className="space-y-4">
      {error ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-danger/30 bg-danger-dim/50 px-4 py-2 text-[12px] text-danger">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}>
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
          title={`Possible transfers · ${suggestions.length}`}
          description="Two legs, two accounts, opposite signs, same amount within three days. Confirming parks both under Equity › Internal-transfer, so they stop counting as spend and income."
          actions={
            highConfidence > 0 ? (
              <Button size="sm" variant="primary" onClick={confirmAll} disabled={busy !== null}>
                {busy === "auto" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                Confirm {highConfidence} high confidence
              </Button>
            ) : null
          }
        />
        {suggestions.length === 0 ? (
          <CardBody>
            <EmptyState
              title="No unmatched pairs"
              description="Import an overlapping statement or move money between two accounts and the pair will show up here. Pairs you dismiss are remembered."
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
                        {money(Math.abs(suggestion.debit.amountCents), suggestion.debit.currency)}
                      </span>
                      <span className="text-[11px] text-faint">
                        {displayDate(suggestion.debit.postedAt)} → {displayDate(suggestion.credit.postedAt)}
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
                        Confirm
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void dismiss(suggestion)}
                        disabled={busy !== null}
                      >
                        Not a transfer
                      </Button>
                    </div>
                  </div>

                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <LegRow leg={suggestion.debit} direction="out" />
                    <LegRow leg={suggestion.credit} direction="in" />
                  </div>

                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {suggestion.reasons.map((reason) => (
                      <span
                        key={reason}
                        className="rounded-full border border-line bg-panel2/60 px-2 py-0.5 text-[10px] text-faint"
                      >
                        {reason}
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
          title={`Confirmed transfers · ${confirmed.length}`}
          description="These legs are excluded from spend, income and coverage until you unlink them."
        />
        {confirmed.length === 0 ? (
          <CardBody>
            <p className="py-4 text-center text-[13px] text-muted">
              Nothing confirmed yet. A confirmed pair is worth keeping: overlapping statements will re-suggest it
              otherwise.
            </p>
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-[12px]">
              <thead className="border-b border-line bg-panel2/50 text-[10px] uppercase tracking-wider text-faint">
                <tr>
                  <th className="px-5 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">Out of</th>
                  <th className="px-3 py-2 font-medium">Into</th>
                  <th className="px-3 py-2 text-right font-medium">Amount</th>
                  <th className="px-3 py-2 font-medium">Matched by</th>
                  <th className="px-5 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {confirmed.map((transfer) => (
                  <tr key={transfer.id} className="group hover:bg-panel2/40">
                    <td className="whitespace-nowrap px-5 py-2 text-muted tnum">
                      {displayDate(transfer.debit.postedAt)}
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
                      {money(Math.abs(transfer.debit.amountCents), transfer.debit.currency)}
                    </td>
                    <td className="px-3 py-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-faint">
                        {transfer.method === "suggested" ? <Sparkles className="h-3 w-3" /> : <ArrowLeftRight className="h-3 w-3" />}
                        {transfer.method}
                      </span>
                    </td>
                    <td className="px-5 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => void unlink(transfer)}
                        disabled={busy !== null}
                        className="text-faint opacity-0 transition-opacity hover:text-danger group-hover:opacity-100"
                        title="Unlink"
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
        {plural(suggestions.length, "pair")} waiting. Matching is amount-exact and account-agnostic: a transfer between
        any two of your accounts is internal, and the two legs no longer distort the analytics totals.
      </p>
    </div>
  );
}

function LegRow({ leg, direction }: { leg: Leg; direction: "out" | "in" }) {
  return (
    <div className="rounded-lg border border-line bg-panel2/40 px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] uppercase tracking-wider text-faint">{direction === "out" ? "Out of" : "Into"}</span>
        <span
          className={cn(
            "text-[12px] tnum",
            direction === "out" ? "text-ink" : "text-accent",
          )}
        >
          {money(leg.amountCents, leg.currency)}
        </span>
      </div>
      <div className="mt-1 truncate text-[12px] text-ink">{leg.accountLabel}</div>
      <div className="truncate text-[11px] text-faint">{leg.description}</div>
    </div>
  );
}
