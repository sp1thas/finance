"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { CategoryPicker, type CategoryOption } from "@/components/category-picker";
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, Textarea } from "@/components/ui/primitives";
import { ApiError, deleteJson, getJson, patchJson, postJson } from "@/lib/client";
import { useAiPreflight } from "@/components/ai-preflight";
import { cn } from "@/lib/cn";
import { useFormat, useT } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n/translate";
import type { RuleFinding } from "@/lib/rules/duplicates";

export type RuleRow = {
  id: string;
  promptText: string;
  categoryPath: string;
  status: string;
  hitCount: number;
  provenance: string;
  createdAt: string;
  summary: string;
  matcher: unknown;
};

type Draft = {
  promptText: string;
  categoryPath: string;
  explanation: string;
  warnings: string[];
  matcher: unknown;
  summary: string;
  test: { matched: number; total: number; conflicts: number; samples: { description: string; amountCents: number; categoryPath?: string | null }[] };
};
const KIND_KEYS: Record<RuleFinding["kind"], MessageKey<"rules">> = {
  duplicate: "kind.duplicate",
  subsumed: "kind.redundant",
  conflict: "kind.conflict",
};

const STATUS_KEYS: Record<string, MessageKey<"rules">> = {
  approved: "status.approved",
  disabled: "status.disabled",
  proposed: "status.proposed",
};

const PROVENANCE_KEYS: Record<string, MessageKey<"rules">> = {
  ai: "provenance.ai",
  "from-transaction": "provenance.from-transaction",
  user: "provenance.user",
};

export function RulesManager({
  rules,
  categories,
  hasKey,
}: {
  rules: RuleRow[];
  categories: CategoryOption[];
  hasKey: boolean;
}) {
  const router = useRouter();
  const t = useT("rules");
  const fmt = useFormat();
  const [instruction, setInstruction] = useState("");
  const [categoryOverride, setCategoryOverride] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const preflight = useAiPreflight();
  const [toast, setToast] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [tests, setTests] = useState<Record<string, Draft["test"]>>({});
  const [improveNotes, setImproveNotes] = useState<string[]>([]);
  const [findings, setFindings] = useState<RuleFinding[] | null>(null);
  const [scanned, setScanned] = useState(0);

  const compile = useCallback(async () => {
    if (instruction.trim().length < 5) return;
    setBusy("compile");
    setError(null);
    try {
      const response = await postJson<{
        draft: {
          promptText: string;
          categoryPath: string;
          explanation: string;
          warnings: string[];
          matcher: unknown;
          summary: string;
        };
        test: Draft["test"];
      }>("/api/rules/compile", { instruction, categoryPath: categoryOverride ?? undefined });
      setDraft({
        promptText: response.draft.promptText || instruction,
        categoryPath: response.draft.categoryPath,
        explanation: response.draft.explanation,
        warnings: response.draft.warnings,
        matcher: response.draft.matcher,
        summary: response.draft.summary,
        test: response.test,
      });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("errorCompile"));
    } finally {
      setBusy(null);
    }
  }, [categoryOverride, instruction, t]);

  const improve = useCallback(async () => {
    if (instruction.trim().length < 5) return;
    setBusy("improve");
    setError(null);
    setImproveNotes([]);
    try {
      const response = await postJson<{ prompt: string; notes: string[]; model: string }>(
        "/api/rules/improve",
        { prompt: instruction, categoryPath: categoryOverride ?? undefined },
      );
      setInstruction(response.prompt);
      setImproveNotes(response.notes);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("errorImprove"));
    } finally {
      setBusy(null);
    }
  }, [categoryOverride, instruction, t]);

  const save = useCallback(
    async (status: "proposed" | "approved") => {
      if (!draft) return;
      setBusy("save");
      try {
        const response = await postJson<{ applied: number }>("/api/rules", {
          promptText: draft.promptText,
          matcher: draft.matcher,
          categoryPath: draft.categoryPath,
          status,
          provenance: "ai",
          applyToExisting: status === "approved",
        });
        setToast(
          status === "approved"
            ? response.applied
              ? t("toastApprovedApplied", { count: response.applied })
              : t("toastApproved")
            : t("toastProposed"),
        );
        setDraft(null);
        setInstruction("");
        router.refresh();
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : t("errorSave"));
      } finally {
        setBusy(null);
      }
    },
    [draft, router, t],
  );

  const setStatus = useCallback(
    async (id: string, status: string) => {
      setBusy(id);
      try {
        await patchJson(`/api/rules/${id}`, { status });
        router.refresh();
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : t("errorUpdate"));
      } finally {
        setBusy(null);
      }
    },
    [router],
  );

  const scanDuplicates = useCallback(async () => {
    setBusy("scan");
    setError(null);
    try {
      const response = await getJson<{ findings: RuleFinding[]; scanned: number }>("/api/rules/duplicates");
      setFindings(response.findings);
      setScanned(response.scanned);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("errorScan"));
    } finally {
      setBusy(null);
    }
  }, [t]);

  const removeFinding = useCallback(
    async (finding: RuleFinding) => {
      setBusy(`remove-${finding.remove.id}`);
      setError(null);
      try {
        await deleteJson(`/api/rules/${finding.remove.id}`);
        const response = await getJson<{ findings: RuleFinding[]; scanned: number }>("/api/rules/duplicates");
        setFindings(response.findings);
        setScanned(response.scanned);
        setToast(t("toastRemoved", { prompt: finding.remove.promptText }));
        router.refresh();
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : t("errorRemove"));
      } finally {
        setBusy(null);
      }
    },
    [router],
  );

  const dismissFinding = useCallback((finding: RuleFinding) => {
    setFindings((current) =>
      (current ?? []).filter(
        (entry) => !(entry.keep.id === finding.keep.id && entry.remove.id === finding.remove.id),
      ),
    );
  }, []);

  const remove = useCallback(
    async (id: string) => {
      if (!window.confirm(t("confirmDelete"))) return;
      setBusy(id);
      try {
        await deleteJson(`/api/rules/${id}`);
        router.refresh();
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : t("errorDelete"));
      } finally {
        setBusy(null);
      }
    },
    [router],
  );

  const test = useCallback(async (rule: RuleRow) => {
    setBusy(`test-${rule.id}`);
    try {
      const response = await postJson<{ test: Draft["test"] }>("/api/rules/test", {
        matcher: rule.matcher,
        categoryPath: rule.categoryPath,
      });
      setTests((current) => ({ ...current, [rule.id]: response.test }));
      setExpanded(rule.id);
    } finally {
      setBusy(null);
    }
  }, []);

  const proposed = rules.filter((rule) => rule.status === "proposed");

  return (
    <div className="space-y-6">
      {preflight.panel}
      {toast ? (
        <div className="rounded-lg border border-accent/25 bg-accent-dim/50 px-4 py-2 text-[12px] text-accent">{toast}</div>
      ) : null}
      {error ? (
        <div className="rounded-lg border border-danger/30 bg-danger-dim/50 px-4 py-2 text-[12px] text-danger">{error}</div>
      ) : null}

      <Card>
        <CardHeader
          title={t("writeTitle")}
          description={t("writeDescription")}
          actions={<Badge tone="info">{t("ruleCount", { count: rules.length })}</Badge>}
        />
        <CardBody className="space-y-3">
          <Textarea
            value={instruction}
            onChange={(event) => setInstruction(event.target.value)}
            placeholder={t("instructionPlaceholder")}
            className="min-h-20"
          />
          <div className="flex flex-wrap items-center gap-2">
            <CategoryPicker
              categories={categories}
              value={categoryOverride}
              onChange={setCategoryOverride}
              placeholder={t("modelPicksCategory")}
              className="min-w-[280px] flex-1"
            />
            <Button
              onClick={() =>
                void preflight.ask({
                  url: "/api/rules/compile",
                  body: { instruction, categoryPath: categoryOverride ?? undefined },
                  label: t("compileWithAi"),
                  onRun: () => void compile(),
                  onError: setError,
                })
              }
              disabled={busy !== null || !hasKey || preflight.checking || instruction.trim().length < 5}
            >
              {busy === "compile" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {t("compileWithAi")}
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                void preflight.ask({
                  url: "/api/rules/improve",
                  body: { prompt: instruction, categoryPath: categoryOverride ?? undefined },
                  label: t("improvePrompt"),
                  onRun: () => void improve(),
                  onError: setError,
                })
              }
              disabled={busy !== null || !hasKey || preflight.checking || instruction.trim().length < 5}
              title={t("improveTitle")}
            >
              {busy === "improve" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              {t("improvePrompt")}
            </Button>
            {!hasKey ? <span className="text-[11px] text-faint">{t("needsKey")}</span> : null}
          </div>

          {improveNotes.length > 0 ? (
            <ul className="space-y-1 rounded-lg border border-line bg-panel2/40 px-3 py-2 text-[11px] leading-relaxed text-muted">
              <li className="text-[10px] uppercase tracking-wider text-faint">{t("clarified")}</li>
              {improveNotes.map((note) => (
                <li key={note}>· {note}</li>
              ))}
            </ul>
          ) : null}

          {draft ? (
            <div className="space-y-3 rounded-xl border border-accent/25 bg-accent-dim/15 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-accent">{t("compiledRule")}</div>
                  <div className="mt-1 text-[13px] text-ink">
                    {draft.categoryPath.split(":").slice(1).join(" › ")}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDraft(null)}
                  className="text-faint hover:text-ink"
                  aria-label={t("closeDraft")}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <Textarea
                value={draft.promptText}
                onChange={(event) => setDraft({ ...draft, promptText: event.target.value })}
                className="min-h-14 bg-panel text-[12.5px]"
              />

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-line bg-panel2/50 px-3 py-2 text-[11px] leading-relaxed text-muted">
                  <div className="mb-1 uppercase tracking-wider text-faint">{t("matcher")}</div>
                  {draft.explanation || t("compiledFromSentence")}
                </div>
                <div className="rounded-lg border border-line bg-panel2/50 px-3 py-2 text-[11px] leading-relaxed text-muted">
                  <div className="mb-1 uppercase tracking-wider text-faint">{t("testAgainstHistory")}</div>
                  {t.rich("matchesOf", {
                    matched: <span className="text-ink tnum">{draft.test.matched}</span>,
                    total: draft.test.total,
                  })}
                  {" · "}
                  {draft.test.conflicts > 0 ? (
                    <span className="text-warn">{t("conflicts", { count: draft.test.conflicts })}</span>
                  ) : (
                    <span className="text-accent">{t("clean")}</span>
                  )}
                </div>
              </div>

              {draft.warnings.length > 0 ? (
                <ul className="space-y-1 text-[11px] text-warn">
                  {draft.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              ) : null}

              <div className="flex items-center gap-2">
                <Button size="sm" variant="primary" onClick={() => void save("approved")} disabled={busy !== null}>
                  {busy === "save" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                  {t("approveApply")}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => void save("proposed")} disabled={busy !== null}>
                  {t("saveProposed")}
                </Button>
              </div>
            </div>
          ) : null}
        </CardBody>
      </Card>

      {proposed.length > 0 ? (
        <Card className="border-warn/25">
          <CardHeader title={t("waitingTitle")} description={t("waitingDescription")} />
          <ul className="divide-y divide-line">
            {proposed.map((rule) => (
              <li key={rule.id} className="flex items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] text-ink">{rule.promptText}</p>
                  <p className="mt-0.5 text-[11px] text-faint">{rule.summary}</p>
                </div>
                <Button size="sm" variant="subtle" onClick={() => void setStatus(rule.id, "approved")} disabled={busy !== null}>
                  {t("approve")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void remove(rule.id)} disabled={busy !== null}>
                  {t("dismiss")}
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card>
        <CardHeader
          title={t("inForceTitle")}
          description={t("inForceDescription")}
          actions={
            <Button size="sm" variant="secondary" onClick={scanDuplicates} disabled={busy !== null || rules.length < 2}>
              {busy === "scan" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Copy className="h-3.5 w-3.5" />}
              {t("findDuplicates")}
            </Button>
          }
        />
        {findings !== null ? (
          <div className="border-b border-line bg-panel2/30 px-5 py-3">
            {findings.length === 0 ? (
              <p className="text-[12px] text-muted">
                {t("noDuplicates", { count: scanned })}
              </p>
            ) : (
              <>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <p className="text-[12px] text-muted">
                    {t("findings", { count: findings.length, scanned })} {t("removeNote")}
                  </p>
                  <button
                    type="button"
                    onClick={() => setFindings(null)}
                    className="text-faint hover:text-ink"
                    title={t("close")}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <ul className="space-y-2">
                  {findings.map((finding) => (
                    <li
                      key={`${finding.kind}-${finding.keep.id}-${finding.remove.id}`}
                      className="rounded-lg border border-line bg-panel px-3 py-2"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={finding.kind === "subsumed" ? "warn" : "danger"}>
                          {t(KIND_KEYS[finding.kind])}
                        </Badge>
                        <span className="min-w-0 flex-1 truncate text-[12px] text-ink">{finding.keep.promptText}</span>
                        <span className="text-[10px] text-faint">{t("keeps")}</span>
                        <span className="min-w-0 flex-1 truncate text-[12px] text-muted line-through">
                          {finding.remove.promptText}
                        </span>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => void removeFinding(finding)}
                          disabled={busy !== null}
                        >
                          {busy === `remove-${finding.remove.id}` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                          {t("remove")}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => dismissFinding(finding)} disabled={busy !== null}>
                          {t("keepBoth")}
                        </Button>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-faint">{finding.reason}</p>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        ) : null}

        {rules.filter((rule) => rule.status !== "proposed").length === 0 ? (
          <CardBody>
            <EmptyState
              title={t("emptyTitle")}
              description={t("emptyDescription")}
              action={
                <a href="/review" className="inline-flex h-9 items-center rounded-lg bg-accent px-4 text-sm font-medium text-on-accent">
                  {t("openReview")}
                </a>
              }
            />
          </CardBody>
        ) : (
          <ul className="divide-y divide-line">
            {rules
              .filter((rule) => rule.status !== "proposed")
              .map((rule) => {
                const result = tests[rule.id];
                const open = expanded === rule.id;
                return (
                  <li key={rule.id} className="px-5 py-3">
                    <div className="flex flex-wrap items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <Badge tone={rule.status === "approved" ? "accent" : "neutral"}>
                            {STATUS_KEYS[rule.status] ? t(STATUS_KEYS[rule.status]) : rule.status}
                          </Badge>
                          <span className="text-[11px] text-faint">{rule.categoryPath.split(":").slice(1).join(" › ")}</span>
                        </div>
                        <p className="mt-1 text-[13px] leading-snug text-ink">{rule.promptText}</p>
                        <p className="mt-0.5 text-[11px] text-faint">
                          {rule.summary} · {t("hits", { count: rule.hitCount })}
                          {rule.provenance !== "user"
                            ? ` · ${PROVENANCE_KEYS[rule.provenance] ? t(PROVENANCE_KEYS[rule.provenance]) : rule.provenance}`
                            : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button size="sm" variant="ghost" onClick={() => void test(rule)} disabled={busy !== null}>
                          {busy === `test-${rule.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
                          {t("test")}
                        </Button>
                        {rule.status === "approved" ? (
                          <Button size="sm" variant="ghost" onClick={() => void setStatus(rule.id, "disabled")} disabled={busy !== null}>
                            {t("disable")}
                          </Button>
                        ) : (
                          <Button size="sm" variant="ghost" onClick={() => void setStatus(rule.id, "approved")} disabled={busy !== null}>
                            {t("enable")}
                          </Button>
                        )}
                        <button
                          type="button"
                          onClick={() => void remove(rule.id)}
                          className="text-faint hover:text-danger"
                          disabled={busy !== null}
                          aria-label={t("deleteRule")}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setExpanded(open ? null : rule.id)}
                          className="text-faint hover:text-ink"
                          aria-label={t("toggleDetails")}
                          aria-expanded={open}
                        >
                          {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>

                    {open && result ? (
                      <div className="mt-2 rounded-lg border border-line bg-panel2/40 px-3 py-2">
                        <div className="text-[11px] text-muted">
                          {t.rich("matchesOf", {
                            matched: <span className="text-ink tnum">{result.matched}</span>,
                            total: result.total,
                          })}
                          {" · "}
                          {result.conflicts > 0 ? (
                            <span className="text-warn">{t("conflicts", { count: result.conflicts })}</span>
                          ) : (
                            <span className="text-accent">{t("noConflicts")}</span>
                          )}
                        </div>
                        {result.samples.length > 0 ? (
                          <ul className="mt-1.5 space-y-0.5 text-[11px] text-faint">
                            {result.samples.slice(0, 6).map((sample) => (
                              <li key={`${sample.description}-${sample.categoryPath}`} className="flex justify-between gap-3">
                                <span className="truncate">{sample.description}</span>
                                <span className="shrink-0 text-[10px]">
                                  {sample.categoryPath && sample.categoryPath !== rule.categoryPath ? (
                                    <span className="text-warn">{t("conflict")}</span>
                                  ) : (
                                    <span className="text-faint">{t("ok")}</span>
                                  )}
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    ) : null}

                    {open && !result ? (
                      <p className="mt-2 text-[11px] text-faint">
                        {t("createdRunTest", { date: fmt.date(rule.createdAt) })}
                      </p>
                    ) : null}
                  </li>
                );
              })}
          </ul>
        )}
      </Card>

      <p className="flex items-center gap-1.5 text-[11px] text-faint">
        <Plus className="h-3 w-3" />
        {t("footer")}
        <span className={cn("ml-auto", hasKey ? "" : "text-warn")}>
          {hasKey ? "" : t("noKeyFooter")}
        </span>
      </p>
    </div>
  );
}
