"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { Badge, Button, Card, CardBody, CardHeader, Field, Input } from "@/components/ui/primitives";
import { ApiError, patchJson } from "@/lib/client";
import { formatTokens, formatUsd } from "@/lib/ai/format";
import type { ModelTask } from "@/lib/config";
import { useT } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n/translate";

type TaskUsage = {
  task: string;
  calls: number;
  failed: number;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  unknownCostCalls: number;
};

const TASK_TITLES: Record<ModelTask, MessageKey<"settings">> = {
  parser: "task.parser",
  categorize: "task.categorize",
  rule: "task.rule",
};

function UsageTable({ rows }: { rows: TaskUsage[] }) {
  const t = useT("settings");
  const tc = useT("common");
  const label = (task: string) => {
    const key = TASK_TITLES[task as ModelTask];
    return key ? t(key) : task;
  };
  if (rows.length === 0) return <p className="text-[12px] text-faint">{t("noCalls")}</p>;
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
          <th className="py-1 font-normal">{t("colTask")}</th>
          <th className="py-1 text-right font-normal">{t("colCalls")}</th>
          <th className="py-1 text-right font-normal">{t("colTokens")}</th>
          <th className="py-1 text-right font-normal">{t("colCost")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.task} className="border-t border-line">
            <td className="py-1.5 text-ink">{label(row.task)}</td>
            <td className="py-1.5 text-right text-muted">
              {row.calls}
              {row.failed ? <span className="text-faint"> {t("failed", { count: row.failed })}</span> : null}
            </td>
            <td className="py-1.5 text-right font-mono text-muted">
              {formatTokens(row.promptTokens)} / {formatTokens(row.completionTokens)}
            </td>
            <td className="py-1.5 text-right font-mono text-ink">
              {formatUsd(row.costUsd)}
              {row.unknownCostCalls ? <span className="text-faint"> {t("unpriced", { count: row.unknownCostCalls })}</span> : null}
            </td>
          </tr>
        ))}
        <tr className="border-t border-line font-medium">
          <td className="py-1.5 text-ink">{tc("total")}</td>
          <td className="py-1.5 text-right text-muted">{total.calls}</td>
          <td className="py-1.5 text-right font-mono text-muted">{formatTokens(total.tokens)}</td>
          <td className="py-1.5 text-right font-mono text-ink">
            {formatUsd(total.cost)}
            {total.unknown ? <span className="text-faint"> {t("unpriced", { count: total.unknown })}</span> : null}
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
  const t = useT("settings");
  const [draft, setDraft] = useState(capUsd === null ? "" : String(capUsd));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const saveCap = async (value: string) => {
    const trimmed = value.trim();
    const cap = trimmed === "" ? null : Number(trimmed);
    if (cap !== null && (!Number.isFinite(cap) || cap < 0)) {
      setError(t("capInvalid"));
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
      setError(caught instanceof ApiError ? caught.message : t("capSaveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const reached = capUsd !== null && monthToDateUsd >= capUsd;

  return (
    <Card>
      <CardHeader
        title={t("usageTitle")}
        description={t("usageDescription")}
        actions={
          capUsd === null ? (
            <Badge>{t("noCap")}</Badge>
          ) : (
            <Badge tone={reached ? "warn" : "accent"}>
              {t("capProgress", { spent: formatUsd(monthToDateUsd), cap: formatUsd(capUsd) })}
            </Badge>
          )
        }
      />
      <CardBody className="space-y-5">
        {error ? <div className="text-[12px] text-danger">{error}</div> : null}
        <Field
          label={t("capLabel")}
          hint={t("capHint")}
        >
          <div className="flex gap-2">
            <Input
              type="number"
              min={0}
              step="0.01"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={t("capPlaceholder")}
              className="max-w-40 font-mono"
            />
            <Button variant="primary" onClick={() => void saveCap(draft)} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : saved ? <Check className="h-4 w-4" /> : null}
              {t("saveCap")}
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
                {t("removeCap")}
              </Button>
            ) : null}
          </div>
        </Field>
        <div>
          <div className="mb-1 text-[10px] uppercase tracking-wider text-faint">{t("thisMonth")}</div>
          <UsageTable rows={thisMonth} />
        </div>
        <div>
          <div className="mb-1 text-[10px] uppercase tracking-wider text-faint">{t("allTime")}</div>
          <UsageTable rows={allTime} />
        </div>
      </CardBody>
    </Card>
  );
}
