"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, ChevronUp, Download, Loader2, Play, Save, X } from "lucide-react";
import { Badge, Button, Card, CardBody, EmptyState, Textarea } from "@/components/ui/primitives";
import { ApiError, patchJson, postJson } from "@/lib/client";
import { cn } from "@/lib/cn";
import { useFormat, useT } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n/translate";

const STATUS: Record<string, MessageKey<"parsers">> = {
  draft: "status.draft",
  approved: "status.approved",
  archived: "status.archived",
};

export type ParserRow = {
  id: string;
  accountId: string;
  accountLabel: string;
  version: number;
  status: string;
  prompt: string;
  spec: Record<string, unknown>;
  model: string | null;
  createdAt: string;
  headerSignature: string;
  testStatementId: string | null;
  statementLabel: string | null;
};

type Preview = {
  anomalies: { kind: string; message: string }[];
  stats: { dataRows: number; parsed: number; skipped: number; badDate: number; badAmount: number };
  transactions: { rowNumber: number; postedAt: string; description: string; amountCents: number; currency: string }[];
};

export function ParsersManager({ parsers }: { parsers: ParserRow[] }) {
  const router = useRouter();
  const t = useT("parsers");
  const fmt = useFormat();
  const [open, setOpen] = useState<string | null>(parsers[0]?.id ?? null);
  const [prompts, setPrompts] = useState<Record<string, string>>(
    Object.fromEntries(parsers.map((parser) => [parser.id, parser.prompt])),
  );
  const [showSpec, setShowSpec] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Record<string, Preview>>({});

  const save = async (parser: ParserRow, status?: string) => {
    setBusy(`${parser.id}-save`);
    setError(null);
    try {
      const spec = showSpec === parser.id ? JSON.parse(prompts[`${parser.id}-spec`] ?? JSON.stringify(parser.spec)) : undefined;
      await patchJson(`/api/parsers/${parser.id}`, {
        prompt: prompts[parser.id],
        ...(spec ? { spec } : {}),
        ...(status ? { status } : {}),
      });
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("saveFailed"));
    } finally {
      setBusy(null);
    }
  };

  const test = async (parser: ParserRow) => {
    if (!parser.testStatementId) return;
    setBusy(`${parser.id}-test`);
    setError(null);
    try {
      const spec = showSpec === parser.id ? JSON.parse(prompts[`${parser.id}-spec`] ?? JSON.stringify(parser.spec)) : parser.spec;
      const response = await postJson<Preview>("/api/parsers/preview", {
        statementId: parser.testStatementId,
        spec,
      });
      setPreviews((current) => ({ ...current, [parser.id]: response }));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("runFailed"));
    } finally {
      setBusy(null);
    }
  };

  if (parsers.length === 0) {
    return (
      <EmptyState
        title={t("emptyTitle")}
        description={t("emptyDescription")}
        action={
          <a href="/import" className="inline-flex h-9 items-center rounded-lg bg-accent px-4 text-sm font-medium text-on-accent">
            {t("importStatement")}
          </a>
        }
      />
    );
  }

  return (
    <div className="space-y-3">
      {error ? (
        <div className="rounded-lg border border-danger/30 bg-danger-dim/50 px-4 py-2 text-[12px] text-danger">{error}</div>
      ) : null}

      {parsers.map((parser) => {
        const isOpen = open === parser.id;
        const preview = previews[parser.id];
        return (
          <Card key={parser.id}>
            <button
              type="button"
              onClick={() => setOpen(isOpen ? null : parser.id)}
              className="flex w-full items-center gap-3 px-5 py-3 text-left"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium text-ink">{parser.accountLabel}</span>
                  <Badge tone={parser.status === "approved" ? "accent" : parser.status === "archived" ? "neutral" : "warn"}>
                    {t("statusVersion", {
                      status: STATUS[parser.status] ? t(STATUS[parser.status]) : parser.status,
                      version: parser.version,
                    })}
                  </Badge>
                  {parser.model ? <Badge tone="info">{parser.model}</Badge> : null}
                  {parser.headerSignature === "" ? <Badge tone="info">{t("imported")}</Badge> : null}
                </div>
                <p className="mt-0.5 truncate text-[11px] text-faint">
                  {parser.headerSignature.slice(0, 90)} · {t("createdOn", { date: fmt.date(parser.createdAt) })}
                </p>
              </div>
              {isOpen ? <ChevronUp className="h-4 w-4 text-faint" /> : <ChevronDown className="h-4 w-4 text-faint" />}
            </button>

            {isOpen ? (
              <CardBody className="space-y-3 border-t border-line">
                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-faint">{t("parserPrompt")}</span>
                  <Textarea
                    value={prompts[parser.id] ?? parser.prompt}
                    onChange={(event) => setPrompts((current) => ({ ...current, [parser.id]: event.target.value }))}
                    className="min-h-32 font-mono text-[12px] leading-relaxed"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="primary" onClick={() => void save(parser)} disabled={busy !== null}>
                    {busy === `${parser.id}-save` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    {t("savePrompt")}
                  </Button>
                  {parser.status !== "approved" ? (
                    <Button size="sm" variant="subtle" onClick={() => void save(parser, "approved")} disabled={busy !== null}>
                      <Check className="h-3.5 w-3.5" />
                      {t("approve")}
                    </Button>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => void save(parser, "archived")} disabled={busy !== null}>
                      {t("archive")}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void test(parser)}
                    disabled={busy !== null || !parser.testStatementId}
                  >
                    {busy === `${parser.id}-test` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                    {t("testLatest")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      if (showSpec === parser.id) {
                        setShowSpec(null);
                        return;
                      }
                      setPrompts((current) => ({
                        ...current,
                        [`${parser.id}-spec`]: JSON.stringify(parser.spec, null, 2),
                      }));
                      setShowSpec(parser.id);
                    }}
                  >
                    {showSpec === parser.id ? t("hideSpec") : t("editSpec")}
                  </Button>
                  <a
                    href={`/api/parsers/${parser.id}/export`}
                    download
                    className="inline-flex h-8 items-center gap-2 rounded-lg px-3 text-[13px] font-medium text-muted hover:bg-panel2 hover:text-ink"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t("export")}
                  </a>
                </div>

                {showSpec === parser.id ? (
                  <Textarea
                    value={prompts[`${parser.id}-spec`] ?? ""}
                    onChange={(event) =>
                      setPrompts((current) => ({ ...current, [`${parser.id}-spec`]: event.target.value }))
                    }
                    className="min-h-64 font-mono text-[11px] leading-relaxed"
                    spellCheck={false}
                  />
                ) : null}

                <p className="text-[11px] text-faint">
                  {t("exportNote")}
                </p>

                {!parser.testStatementId ? (
                  <p className="text-[11px] text-faint">{t("noStatement")}</p>
                ) : (
                  <p className="text-[11px] text-faint">{t("testsAgainst", { filename: parser.statementLabel ?? "" })}</p>
                )}

                {preview ? (
                  <div className="space-y-2 rounded-lg border border-line bg-panel2/40 p-3">
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted">
                      <span>
                        {t.rich("parsedOf", {
                          parsed: <span className="text-ink tnum">{preview.stats.parsed}</span>,
                          total: preview.stats.dataRows,
                        })}
                      </span>
                      <span>{t("skipped", { count: preview.stats.skipped })}</span>
                      <span>{t("badDates", { count: preview.stats.badDate })}</span>
                      {preview.anomalies.length > 0 ? (
                        <span className="text-warn">{preview.anomalies[0].message}</span>
                      ) : (
                        <span className="text-accent">{t("clean")}</span>
                      )}
                    </div>
                    <div className="overflow-hidden rounded-md border border-line">
                      <table className="w-full text-left text-[11.5px]">
                        <tbody className="divide-y divide-line">
                          {preview.transactions.slice(0, 6).map((transaction) => (
                            <tr key={`${transaction.rowNumber}-${transaction.description}`}>
                              <td className="whitespace-nowrap px-2.5 py-1.5 text-faint tnum">{fmt.date(transaction.postedAt)}</td>
                              <td className="max-w-[320px] truncate px-2.5 py-1.5 text-ink">{transaction.description}</td>
                              <td className={cn("whitespace-nowrap px-2.5 py-1.5 text-right tnum", transaction.amountCents < 0 ? "text-ink" : "text-accent")}>
                                {fmt.money(transaction.amountCents, transaction.currency)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : null}
              </CardBody>
            ) : null}
          </Card>
        );
      })}

      <p className="flex items-center gap-2 px-1 text-[11px] text-faint">
        <X className="h-3 w-3" />
        {t("regenerateHint")}
      </p>
    </div>
  );
}
