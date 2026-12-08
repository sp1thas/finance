"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Layers,
  Loader2,
  Sparkles,
  SkipForward,
  Wand2,
  X,
} from "lucide-react";
import { CategoryPicker, type CategoryOption } from "@/components/category-picker";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Input,
  Kbd,
  Select,
  Textarea,
} from "@/components/ui/primitives";
import { ApiError, patchJson, postJson } from "@/lib/client";
import { useAiPreflight } from "@/components/ai-preflight";
import { cn } from "@/lib/cn";
import { useFormat, useT } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n/translate";

const STATUS_KEYS: Record<string, MessageKey<"review">> = {
  suggested: "status.suggested",
  uncategorized: "status.uncategorized",
  approved: "status.approved",
  excluded: "status.excluded",
};

export type QueueItem = {
  id: string;
  postedAt: string;
  description: string;
  counterparty: string | null;
  vendor: string | null;
  amountCents: number;
  currency: string;
  categoryPath: string | null;
  confidence: number | null;
  reason: string | null;
  status: string;
  source: string | null;
  accountLabel: string;
};

type Cluster = { vendor: string; count: number; suggestedPath: string | null };

type Proposal = {
  promptText: string;
  matcher: unknown;
  rationale: string;
  categoryPath: string;
  source: string;
};

type RuleTest = {
  total: number;
  matched: number;
  conflicts: number;
  samples: { description: string; amountCents: number; categoryPath?: string | null }[];
};

export function ReviewQueue({
  items,
  categories,
  clusters,
  accounts,
  accountId,
  nextHref,
  previousHref,
  hasKey,
}: {
  items: QueueItem[];
  categories: CategoryOption[];
  clusters: Cluster[];
  accounts: { id: string; label: string }[];
  accountId: string;
  nextHref: string | null;
  previousHref: string | null;
  hasKey: boolean;
}) {
  const router = useRouter();
  const t = useT("review");
  const fmt = useFormat();
  const [queue, setQueue] = useState<QueueItem[]>(items);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<string | null>(items[0]?.categoryPath ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  const preflight = useAiPreflight();
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [proposalFor, setProposalFor] = useState<string | null>(null);
  const [proposalTest, setProposalTest] = useState<RuleTest | null>(null);
  const [promptDraft, setPromptDraft] = useState("");
  const [applyToExisting, setApplyToExisting] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const focus = queue[index] ?? null;
  const awaiting = queue.length;
  const scoped = Boolean(accountId);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return queue;
    return queue.filter((item) => item.description.toLowerCase().includes(needle) || (item.vendor ?? "").toLowerCase().includes(needle));
  }, [queue, search]);

  useEffect(() => {
    setPicked(focus?.categoryPath ?? null);
  }, [focus?.id, focus?.categoryPath]);

  const remove = useCallback((id: string) => {
    setQueue((current) => {
      const next = current.filter((item) => item.id !== id);
      setIndex((value) => Math.min(value, Math.max(next.length - 1, 0)));
      return next;
    });
  }, []);

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 4000);
  };

  /** Advisory only: no transaction is written, the prompt just follows the pick. */
  const proposeFor = useCallback(async (transactionId: string, categoryPath: string) => {
    try {
      const response = await postJson<{ proposal: Proposal; test: RuleTest; warning: string | null }>(
        "/api/rules/propose",
        { transactionId, categoryPath, mode: "local" },
      );
      setProposal({ ...response.proposal, categoryPath });
      setProposalFor(transactionId);
      setPromptDraft(response.proposal.promptText);
      setProposalTest(response.test);
      setApplyToExisting(true);
    } catch {
      // The proposal is a convenience; approving later offers it again.
    }
  }, []);

  const loadTest = useCallback(async (matcher: unknown, categoryPath: string) => {
    try {
      const response = await postJson<{ test: RuleTest }>("/api/rules/test", { matcher, categoryPath });
      setProposalTest(response.test);
    } catch {
      setProposalTest(null);
    }
  }, []);

  const categorize = useCallback(
    async (item: QueueItem, categoryPath: string) => {
      setBusy("categorize");
      setError(null);
      try {
        const response = await patchJson<{ transaction: QueueItem; proposal: Proposal | null }>(
          `/api/transactions/${item.id}`,
          { categoryPath },
        );
        remove(item.id);
        router.refresh();
        if (response.proposal && !(proposalFor === item.id && proposal?.categoryPath === categoryPath)) {
          setProposal({ ...response.proposal, categoryPath });
          setProposalFor(item.id);
          setPromptDraft(response.proposal.promptText);
          setProposalTest(null);
          setApplyToExisting(true);
          void loadTest(response.proposal.matcher, categoryPath);
        }
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : t("errorCategorise"));
      } finally {
        setBusy(null);
      }
    },
    [remove, router, loadTest, proposal, proposalFor, t],
  );

  const approveSuggestion = useCallback(
    async (item: QueueItem) => {
      const target = picked ?? item.categoryPath;
      if (!target) return;
      if (item.categoryPath !== target) {
        await categorize(item, target);
        return;
      }
      setBusy("approve");
      setError(null);
      try {
        const response = await patchJson<{ proposal: Proposal | null }>(`/api/transactions/${item.id}`, {
          status: "approved",
        });
        remove(item.id);
        router.refresh();
        if (response.proposal && !(proposalFor === item.id && proposal?.categoryPath === target)) {
          setProposal({ ...response.proposal, categoryPath: target });
          setProposalFor(item.id);
          setPromptDraft(response.proposal.promptText);
          setProposalTest(null);
          setApplyToExisting(true);
          void loadTest(response.proposal.matcher, target);
        }
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : t("errorApprove"));
      } finally {
        setBusy(null);
      }
    },
    [categorize, picked, remove, router, loadTest, proposal, proposalFor, t],
  );

  const suggestBatch = useCallback(async () => {
    const ids = queue.slice(0, 25).map((item) => item.id);
    if (ids.length === 0) return;
    setBusy("suggest");
    setError(null);
    try {
      const response = await postJson<{
        ruleMatched: number;
        applied: number;
        autoApproved: number;
        failures: string[];
        model: string;
        transactions: { id: string; categoryPath: string | null; confidence: number | null; reason: string | null; status: string; vendor: string | null }[];
      }>("/api/suggest", { ids });

      const byId = new Map(response.transactions.map((row) => [row.id, row]));
      const settled = new Set(
        response.transactions.filter((row) => row.status === "approved").map((row) => row.id),
      );
      const survivors = queue.filter((item) => !settled.has(item.id)).length;

      setQueue((current) =>
        current.flatMap((item) => {
          if (settled.has(item.id)) return [];
          const update = byId.get(item.id);
          if (!update) return [item];
          return [
            {
              ...item,
              categoryPath: update.categoryPath,
              confidence: update.confidence,
              reason: update.reason,
              status: update.status,
              vendor: update.vendor ?? item.vendor,
            },
          ];
        }),
      );
      setIndex((value) => Math.max(0, Math.min(value, survivors - 1)));

      if (response.failures.length > 0) setError(response.failures[0]);
      const bits: string[] = [];
      if (response.ruleMatched > 0) {
        bits.push(t("settledByRules", { count: response.ruleMatched }));
      }
      if (response.applied > 0) bits.push(t("suggestedByModel", { count: response.applied, model: response.model }));
      showToast(bits.length > 0 ? bits.join(" · ") : t("rulesCoveredBatch"));
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("errorSuggest"));
    } finally {
      setBusy(null);
    }
  }, [queue, router, t]);

  const sharpen = useCallback(async () => {
    if (!proposal || !proposalFor) return;
    setBusy("sharpen");
    try {
      const response = await postJson<{ proposal: Proposal; test: RuleTest; warning: string | null }>(
        "/api/rules/propose",
        { transactionId: proposalFor, categoryPath: proposal.categoryPath, mode: "ai" },
      );
      setProposal(response.proposal);
      setPromptDraft(response.proposal.promptText);
      setProposalTest(response.test);
      if (response.warning) setError(response.warning);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("errorSharpen"));
    } finally {
      setBusy(null);
    }
  }, [proposal, proposalFor, t]);

  const saveProposal = useCallback(async () => {
    if (!proposal) return;
    setBusy("rule");
    try {
      const response = await postJson<{ rule: { id: string }; applied: number }>("/api/rules", {
        promptText: promptDraft,
        matcher: proposal.matcher,
        categoryPath: proposal.categoryPath,
        status: "approved",
        provenance: proposal.source === "ai" ? "ai" : "from-transaction",
        applyToExisting,
      });
      showToast(response.applied ? t("ruleSavedApplied", { count: response.applied }) : t("ruleSaved"));
      setProposal(null);
      setProposalFor(null);
      setProposalTest(null);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("errorSaveRule"));
    } finally {
      setBusy(null);
    }
  }, [applyToExisting, promptDraft, proposal, router, t]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (event.metaKey || event.ctrlKey) return;
      if (event.key === "j") setIndex((value) => Math.min(value + 1, Math.max(queue.length - 1, 0)));
      if (event.key === "k") setIndex((value) => Math.max(value - 1, 0));
      if (event.key === "Enter" && focus && picked) {
        event.preventDefault();
        void approveSuggestion(focus);
      }
      if (event.key === "s" && focus) setIndex((value) => Math.min(value + 1, Math.max(queue.length - 1, 0)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [approveSuggestion, focus, picked, queue.length]);

  if (queue.length === 0) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <span className="text-[10px] uppercase tracking-wider text-faint">{t("account")}</span>
          <AccountFilter
            accounts={accounts}
            accountId={accountId}
            onChange={(value) => router.push(value ? `/review?account=${encodeURIComponent(value)}` : "/review")}
          />
        </div>
        <EmptyState
          title={
            nextHref ? t("emptyPageTitle") : scoped ? t("emptyAccountTitle") : t("emptyTitle")
          }
          description={
            nextHref
              ? t("emptyPageDescription")
              : scoped
                ? t("emptyAccountDescription")
                : t("emptyDescription")
          }
          action={
            <div className="flex flex-wrap gap-2">
              {nextHref ? (
                <Link
                  href={nextHref}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-medium text-on-accent"
                >
                  {t("nextPage")}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              ) : (
                <a
                  href="/import"
                  className="inline-flex h-9 items-center rounded-lg bg-accent px-4 text-sm font-medium text-on-accent"
                >
                  {t("importStatement")}
                </a>
              )}
              {previousHref ? (
                <Link
                  href={previousHref}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-panel2 px-4 text-sm font-medium text-ink"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  {t("previousPage")}
                </Link>
              ) : null}
              {!nextHref ? (
                <a
                  href="/rules"
                  className="inline-flex h-9 items-center rounded-lg border border-line bg-panel2 px-4 text-sm font-medium text-ink"
                >
                  {t("openRules")}
                </a>
              ) : null}
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {preflight.panel}
      {toast ? (
        <div className="flex items-center gap-2 rounded-lg border border-accent/25 bg-accent-dim/60 px-4 py-2.5 text-[13px] text-accent">
          <CheckCircle2 className="h-4 w-4" />
          {toast}
        </div>
      ) : null}

      {error ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-danger/30 bg-danger-dim/50 px-4 py-2.5 text-[13px] text-danger">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label={t("dismissError")}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {clusters.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel px-4 py-3">
          <Layers className="h-4 w-4 text-faint" />
          <span className="text-[12px] text-muted">{t("acrossMerchants", { count: awaiting })}</span>
          {clusters.slice(0, 6).map((cluster) => (
            <span
              key={cluster.vendor}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel2 px-2.5 py-1 text-[11px] text-muted"
            >
              {cluster.vendor}
              <span className="tnum text-faint">{cluster.count}</span>
            </span>
          ))}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <Card className="overflow-hidden">
          <CardHeader
            title={t("queueTitle", { count: queue.length })}
            description={t("queueDescription")}
            actions={
              <Button
                size="sm"
                onClick={() =>
                  void preflight.ask({
                    url: "/api/suggest",
                    body: { ids: queue.slice(0, 25).map((item) => item.id) },
                    label: t("suggestCategories"),
                    onRun: () => void suggestBatch(),
                    onError: setError,
                  })
                }
                disabled={busy !== null || !hasKey || preflight.checking || queue.length === 0}
              >
                {busy === "suggest" || preflight.checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {t("suggest25")}
              </Button>
            }
          />
          <div className="flex items-center gap-2 border-b border-line px-3 py-2">
            <AccountFilter
              accounts={accounts}
              accountId={accountId}
              onChange={(value) => router.push(value ? `/review?account=${encodeURIComponent(value)}` : "/review")}
            />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("filterQueue")}
              className="h-8 flex-1 text-[12px]"
            />
          </div>
          {previousHref || nextHref ? (
            <div className="flex items-center justify-between border-b border-line px-3 py-2 text-[11px] text-faint">
              <PagerLink href={previousHref} direction="previous" label={t("previous")} />
              <span className="tnum">{t("thisPage")}</span>
              <PagerLink href={nextHref} direction="next" label={t("next")} />
            </div>
          ) : null}
          <ul className="max-h-[560px] divide-y divide-line overflow-y-auto">
            {visible.map((item) => {
              const itemIndex = queue.findIndex((row) => row.id === item.id);
              const active = itemIndex === index;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => setIndex(itemIndex)}
                    className={cn(
                      "flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors",
                      active ? "bg-panel2" : "hover:bg-panel2/50",
                    )}
                  >
                    <span className="mt-0.5 w-16 shrink-0 text-[11px] text-faint tnum">
                      {fmt.date(item.postedAt)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] text-ink">{item.description}</span>
                      <span className="mt-0.5 block truncate text-[11px] text-faint">
                        {item.categoryPath
                          ? `${item.categoryPath.split(":").slice(1).join(" › ")}${item.confidence ? ` · ${fmt.percent(item.confidence)}` : ""}`
                          : t("uncategorisedLower")}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "shrink-0 text-right text-[12px] tnum",
                        item.amountCents < 0 ? "text-ink" : "text-accent",
                      )}
                    >
                      {fmt.money(item.amountCents, item.currency)}
                    </span>
                    {item.status === "suggested" ? <span className="mt-1 h-1.5 w-1.5 rounded-full bg-warn" /> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>

        <div className="space-y-4">
          {focus ? (
            <Card>
              <CardHeader
                title={t("decide")}
                description={focus.accountLabel}
                actions={<Badge tone={focus.status === "suggested" ? "warn" : "neutral"}>
                    {STATUS_KEYS[focus.status] ? t(STATUS_KEYS[focus.status]) : focus.status}
                  </Badge>}
              />
              <CardBody className="space-y-4">
                <div>
                  <p className="text-[15px] leading-snug text-ink">{focus.description}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-[12px] text-faint">
                    <span className="tnum">{fmt.date(focus.postedAt)}</span>
                    <span
                      className={cn(
                        "text-[15px] font-medium tnum",
                        focus.amountCents < 0 ? "text-ink" : "text-accent",
                      )}
                    >
                      {fmt.money(focus.amountCents, focus.currency)}
                    </span>
                    {focus.vendor ? <Badge>{focus.vendor}</Badge> : null}
                    {focus.source ? <Badge tone="info">{focus.source}</Badge> : null}
                  </div>
                </div>

                {focus.reason ? (
                  <div className="rounded-lg border border-line bg-panel2/50 px-3 py-2 text-[12px] leading-relaxed text-muted">
                    {focus.reason}
                  </div>
                ) : null}

                <div className="space-y-2">
                  <span className="block text-[11px] font-medium uppercase tracking-wider text-faint">{t("category")}</span>
                  <CategoryPicker
                    categories={categories}
                    value={picked}
                    onChange={(path) => {
                      setPicked(path);
                      if (focus && path !== focus.categoryPath) {
                        void proposeFor(focus.id, path);
                      }
                    }}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    onClick={() => void approveSuggestion(focus)}
                    disabled={busy !== null || !picked}
                  >
                    {busy === "approve" || busy === "categorize" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Check className="h-4 w-4" />
                    )}
                    {focus.status === "suggested" && focus.categoryPath === picked ? t("acceptSuggestion") : t("approve")}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => setIndex((value) => Math.min(value + 1, queue.length - 1))}
                    disabled={busy !== null}
                  >
                    <SkipForward className="h-4 w-4" />
                    {t("skip")}
                  </Button>
                  <span className="ml-auto flex items-center gap-1.5 text-[11px] text-faint">
                    <Kbd>j</Kbd>
                    <Kbd>k</Kbd>
                    <Kbd>↵</Kbd>
                  </span>
                </div>
              </CardBody>
            </Card>
          ) : null}

          {proposal ? (
            <Card className="border-accent/25">
              <CardHeader
                title={t("widenTitle")}
                description={proposal.rationale}
                actions={
                  <>
                    <Badge tone="accent">{t("proposalBadge")}</Badge>
                    <button
                      type="button"
                      onClick={() => {
                        setProposal(null);
                        setProposalFor(null);
                      }}
                      className="text-faint hover:text-ink"
                      aria-label={t("closeProposal")}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </>
                }
              />
              <CardBody className="space-y-3">
                <Textarea
                  value={promptDraft}
                  onChange={(event) => setPromptDraft(event.target.value)}
                  className="min-h-16 text-[12.5px]"
                />
                <div className="rounded-lg border border-line bg-panel2/50 px-3 py-2 text-[11px] leading-relaxed text-muted">
                  {proposalTest ? (
                    <>
                      {t.rich("matchesPast", {
                        matched: <span className="text-ink tnum">{proposalTest.matched}</span>,
                        total: proposalTest.total,
                      })}
                      {proposalTest.conflicts > 0 ? (
                        <span className="text-warn">{t("conflictsOther", { count: proposalTest.conflicts })}</span>
                      ) : (
                        <span className="text-accent">{t("noConflicts")}</span>
                      )}
                    </>
                  ) : (
                    t("testingHistory")
                  )}
                </div>

                {proposalTest && proposalTest.samples.length > 0 ? (
                  <ul className="max-h-28 space-y-1 overflow-y-auto text-[11px] text-faint">
                    {proposalTest.samples.slice(0, 5).map((sample) => (
                      <li key={`${sample.description}-${sample.amountCents}`} className="flex justify-between gap-3">
                        <span className="truncate">{sample.description}</span>
                        <span className="tnum">{fmt.money(sample.amountCents)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}

                <label className="flex items-center gap-2 text-[12px] text-muted">
                  <input
                    type="checkbox"
                    checked={applyToExisting}
                    onChange={(event) => setApplyToExisting(event.target.checked)}
                    className="h-3.5 w-3.5 accent-accent"
                  />
                  {t("applyExisting")}
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="primary" size="sm" onClick={saveProposal} disabled={busy !== null}>
                    {busy === "rule" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                    {t("saveRule")}
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() =>
                      proposal && proposalFor
                        ? void preflight.ask({
                            url: "/api/rules/propose",
                            body: { transactionId: proposalFor, categoryPath: proposal.categoryPath, mode: "ai" },
                            label: t("sharpenWithAi"),
                            onRun: () => void sharpen(),
                            onError: setError,
                          })
                        : undefined
                    }
                    disabled={busy !== null || !hasKey || preflight.checking}
                  >
                    {busy === "sharpen" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
                    {t("sharpenWithAi")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setProposal(null);
                      setProposalFor(null);
                    }}
                  >
                    {t("notNow")}
                  </Button>
                </div>
              </CardBody>
            </Card>
          ) : null}

          <div className="flex items-center justify-between rounded-lg border border-line bg-panel/60 px-4 py-2.5 text-[12px] text-faint">
            <span className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" />
              {hasKey ? t("aiHintReady") : t("aiHintMissing")}
            </span>
            <a href="/transactions" className="inline-flex items-center gap-1 text-muted hover:text-ink">
              {t("allTransactions")} <ArrowRight className="h-3 w-3" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

function AccountFilter({
  accounts,
  accountId,
  onChange,
}: {
  accounts: { id: string; label: string }[];
  accountId: string;
  onChange: (value: string) => void;
}) {
  const t = useT("review");
  return (
    <Select
      value={accountId}
      onChange={(event) => onChange(event.target.value)}
      wrapperClassName="w-[185px]"
      className="h-8 text-[12px]"
      aria-label={t("filterByAccount")}
    >
      <option value="">{t("allAccounts")}</option>
      {accounts.map((account) => (
        <option key={account.id} value={account.id}>
          {account.label}
        </option>
      ))}
    </Select>
  );
}

function PagerLink({
  href,
  direction,
  label,
}: {
  href: string | null;
  direction: "previous" | "next";
  label: string;
}) {
  const icon = direction === "previous" ? <ArrowLeft className="h-3 w-3" /> : <ArrowRight className="h-3 w-3" />;
  if (!href) {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-line/60 px-2 py-1 opacity-40">
        {direction === "previous" ? icon : null}
        {label}
        {direction === "next" ? icon : null}
      </span>
    );
  }
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1 rounded-md border border-line bg-panel2 px-2 py-1 text-muted transition-colors hover:border-line-strong hover:text-ink"
    >
      {direction === "previous" ? icon : null}
      {label}
      {direction === "next" ? icon : null}
    </Link>
  );
}
