"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { Badge, Button, Card, CardBody, CardHeader, Field, Input } from "@/components/ui/primitives";
import { ApiError, patchJson } from "@/lib/client";
import { formatTokens, formatUsd } from "@/lib/ai/format";
import { TASK_LABELS, type ModelTask } from "@/lib/config";

type TaskUsage = {
  task: string;
  calls: number;
  failed: number;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  unknownCostCalls: number;
};

const label = (task: string) => TASK_LABELS[task as ModelTask]?.title ?? task;

function UsageTable({ rows }: { rows: TaskUsage[] }) {
  if (rows.length === 0) return <p className="text-[12px] text-faint">No model calls yet.</p>;
  const total = rows.reduce(
    (sum, row) => ({
      calls: sum.calls + row.calls,
      failed: sum.failed + row.failed,
      tokens: sum.tokens + row.promptTokens + row.completionTokens,
      cost: sum.cost + row.costUsd,
      unknown: sum.unknown + row.unknownCostCalls,
    }),
    { calls: 0, failed: 0, tokens: 0, cost: 0, unknown: 0 },
  );
  return (
    <table className="w-full text-[12px]">
      <thead>
        <tr className="text-left text-[10px] uppercase tracking-wider text-faint">
          <th className="py-1 font-normal">Task</th>
          <th className="py-1 text-right font-normal">Calls</th>
          <th className="py-1 text-right font-normal">Tokens in / out</th>
          <th className="py-1 text-right font-normal">Known cost</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.task} className="border-t border-line">
            <td className="py-1.5 text-ink">{label(row.task)}</td>
            <td className="py-1.5 text-right text-muted">
              {row.calls}
              {row.failed ? <span className="text-faint"> ({row.failed} failed)</span> : null}
            </td>
            <td className="py-1.5 text-right font-mono text-muted">
              {formatTokens(row.promptTokens)} / {formatTokens(row.completionTokens)}
            </td>
            <td className="py-1.5 text-right font-mono text-ink">
              {formatUsd(row.costUsd)}
              {row.unknownCostCalls ? <span className="text-faint"> +{row.unknownCostCalls} unpriced</span> : null}
            </td>
          </tr>
        ))}
        <tr className="border-t border-line font-medium">
          <td className="py-1.5 text-ink">Total</td>
          <td className="py-1.5 text-right text-muted">{total.calls}</td>
          <td className="py-1.5 text-right font-mono text-muted">{formatTokens(total.tokens)}</td>
          <td className="py-1.5 text-right font-mono text-ink">
            {formatUsd(total.cost)}
            {total.unknown ? <span className="text-faint"> +{total.unknown} unpriced</span> : null}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

export function UsageCard({
  allTime,
  thisMonth,
  monthToDateUsd,
  capUsd,
}: {
  allTime: TaskUsage[];
  thisMonth: TaskUsage[];
  monthToDateUsd: number;
  capUsd: number | null;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState(capUsd === null ? "" : String(capUsd));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const saveCap = async (value: string) => {
    const trimmed = value.trim();
    const cap = trimmed === "" ? null : Number(trimmed);
    if (cap !== null && (!Number.isFinite(cap) || cap < 0)) {
      setError("The cap must be a positive number of dollars, or empty for no cap");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await patchJson("/api/settings", { monthlySpendCapUsd: cap });
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not save the cap");
    } finally {
      setBusy(false);
    }
  };

  const reached = capUsd !== null && monthToDateUsd >= capUsd;

  return (
    <Card>
      <CardHeader
        title="Model usage and spend cap"
        description="Totals come straight from the log of every model call. The month is the calendar month in UTC."
        actions={
          capUsd === null ? (
            <Badge>no cap</Badge>
          ) : (
            <Badge tone={reached ? "warn" : "accent"}>
              {formatUsd(monthToDateUsd)} of {formatUsd(capUsd)} this month
            </Badge>
          )
        }
      />
      <CardBody className="space-y-5">
        {error ? <div className="text-[12px] text-danger">{error}</div> : null}
        <Field
          label="Monthly spend cap (USD)"
          hint="When this month's known spend reaches the cap, or a call's estimated cost would pass it, the call is refused with a message and nothing is sent. Calls with unknown pricing (a local endpoint) are not counted and not blocked. Empty means no cap."
        >
          <div className="flex gap-2">
            <Input
              type="number"
              min={0}
              step="0.01"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="No cap"
              className="max-w-40 font-mono"
            />
            <Button variant="primary" onClick={() => void saveCap(draft)} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : saved ? <Check className="h-4 w-4" /> : null}
              Save cap
            </Button>
            {capUsd !== null ? (
              <Button
                variant="ghost"
                onClick={() => {
                  setDraft("");
                  void saveCap("");
                }}
                disabled={busy}
              >
                Remove cap
              </Button>
            ) : null}
          </div>
        </Field>
        <div>
          <div className="mb-1 text-[10px] uppercase tracking-wider text-faint">This month</div>
          <UsageTable rows={thisMonth} />
        </div>
        <div>
          <div className="mb-1 text-[10px] uppercase tracking-wider text-faint">All time</div>
          <UsageTable rows={allTime} />
        </div>
      </CardBody>
    </Card>
  );
}
