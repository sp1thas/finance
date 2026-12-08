"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, CheckCircle2, ChevronLeft, ChevronRight, Loader2, Search, Trash2, X } from "lucide-react";
import { CategoryPicker, type CategoryOption } from "@/components/category-picker";
import { ProposalBar, type Proposal } from "@/components/proposal-bar";
import { Badge, Button, Card, Input, Select } from "@/components/ui/primitives";
import { ApiError, deleteJson, patchJson, postJson } from "@/lib/client";
import { cn } from "@/lib/cn";
import { statusTone } from "@/lib/format";
import { useFormat, useT } from "@/lib/i18n/client";
import { statusLabel } from "./status";

export type TableRow = {
  id: string;
  postedAt: string;
  description: string;
  counterparty: string | null;
  vendor: string | null;
  amountCents: number;
  currency: string;
  categoryPath: string | null;
  confidence: number | null;
  status: string;
  accountLabel: string;
  source: string | null;
};

export type Filters = {
  q: string;
  status: string;
  source: string;
  accountId: string;
  person: string;
  category: string;
  vendor: string;
  from: string;
  to: string;
  page: number;
};

export function TransactionsTable({
  rows,
  categories,
  accounts,
  persons,
  categoryOptions,
  filters,
}: {
  rows: TableRow[];
  categories: CategoryOption[];
  accounts: { id: string; label: string }[];
  persons: string[];
  categoryOptions: { path: string; label: string }[];
  filters: Filters;
}) {
  const router = useRouter();
  const t = useT("transactions");
  const tc = useT("common");
  const fmt = useFormat();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const toggle = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allSelected = rows.length > 0 && rows.every((row) => selected.has(row.id));

  const categorize = useCallback(
    async (row: TableRow, categoryPath: string) => {
      setBusy(row.id);
      setError(null);
      try {
        const response = await patchJson<{ proposal: Proposal | null }>(`/api/transactions/${row.id}`, {
          categoryPath,
        });
        setEditing(null);
        if (response.proposal) setProposal({ ...response.proposal, categoryPath });
        router.refresh();
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : t("categoriseFailed"));
      } finally {
        setBusy(null);
      }
    },
    [router, t],
  );

  const approveSelected = useCallback(async () => {
    if (selected.size === 0) return;
    setBusy("bulk");
    try {
      await postJson("/api/transactions/bulk", { ids: [...selected], action: "approve" });
      setToast(t("approvedCount", { count: selected.size }));
      setSelected(new Set());
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("bulkApproveFailed"));
    } finally {
      setBusy(null);
    }
  }, [router, selected, t]);

  const resetSelected = useCallback(async () => {
    if (selected.size === 0) return;
    setBusy("bulk");
    try {
      await postJson("/api/transactions/bulk", { ids: [...selected], action: "reset" });
      setToast(t("resetCount", { count: selected.size }));
      setSelected(new Set());
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("bulkResetFailed"));
    } finally {
      setBusy(null);
    }
  }, [router, selected, t]);

  const remove = useCallback(
    async (id: string) => {
      if (!window.confirm(t("confirmDelete"))) return;
      setBusy(id);
      try {
        await deleteJson(`/api/transactions/${id}`);
        setToast(t("deleted"));
        router.refresh();
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : t("deleteFailed"));
      } finally {
        setBusy(null);
      }
    },
    [router, t],
  );

  const filterQuery = (page: number) => {
    const params = new URLSearchParams();
    if (filters.q) params.set("q", filters.q);
    if (filters.status && filters.status !== "all") params.set("status", filters.status);
    if (filters.source && filters.source !== "all") params.set("source", filters.source);
    if (filters.accountId) params.set("accountId", filters.accountId);
    if (filters.person) params.set("person", filters.person);
    if (filters.category) params.set("category", filters.category);
    if (filters.vendor) params.set("vendor", filters.vendor);
    if (filters.from) params.set("from", filters.from);
    if (filters.to) params.set("to", filters.to);
    if (page > 1) params.set("page", String(page));
    const query = params.toString();
    return query ? `/transactions?${query}` : "/transactions";
  };

  return (
    <div className="space-y-4">
      <Card className="p-3">
        <form method="get" className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[180px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" />
            <Input name="q" defaultValue={filters.q} placeholder={t("searchPlaceholder")} className="pl-8" />
          </div>
          <Select name="status" defaultValue={filters.status || "all"} wrapperClassName="w-[150px]">
            <option value="all">{t("allStatuses")}</option>
            <option value="uncategorized">{tc("status.uncategorized")}</option>
            <option value="suggested">{tc("status.suggested")}</option>
            <option value="approved">{tc("status.approved")}</option>
            <option value="excluded">{tc("status.excluded")}</option>
          </Select>
          <Select name="source" defaultValue={filters.source || "all"} wrapperClassName="w-[130px]" title={t("sourceTitle")}>
            <option value="all">{t("anySource")}</option>
            <option value="ai">{t("source.ai")}</option>
            <option value="rule">{t("source.rule")}</option>
            <option value="memory">{t("source.memory")}</option>
            <option value="manual">{t("source.manual")}</option>
          </Select>
          <Select name="accountId" defaultValue={filters.accountId} wrapperClassName="w-[210px]">
            <option value="">{t("allAccounts")}</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.label}
              </option>
            ))}
          </Select>
          <Select name="person" defaultValue={filters.person} wrapperClassName="w-[130px]">
            <option value="">{t("anyone")}</option>
            {persons.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
          <Select name="category" defaultValue={filters.category} wrapperClassName="w-[165px]">
            <option value="">{t("allCategories")}</option>
            {categoryOptions.map((option) => (
              <option key={option.path} value={option.path}>
                {option.label}
              </option>
            ))}
          </Select>
          <Input
            name="vendor"
            defaultValue={filters.vendor}
            placeholder={t("vendorPlaceholder")}
            className="w-[140px]"
          />
          <Input type="date" name="from" defaultValue={filters.from} className="w-[145px]" aria-label={tc("from")} />
          <Input type="date" name="to" defaultValue={filters.to} className="w-[145px]" aria-label={tc("to")} />
          <Button type="submit" variant="secondary">
            {tc("filter")}
          </Button>
        </form>
      </Card>

      {toast ? (
        <div className="flex items-center gap-2 rounded-lg border border-accent/25 bg-accent-dim/50 px-4 py-2 text-[12px] text-accent">
          <CheckCircle2 className="h-3.5 w-3.5" />
          {toast}
          <button type="button" className="ml-auto text-faint" onClick={() => setToast(null)} aria-label={tc("close")}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {error ? (
        <div className="rounded-lg border border-danger/30 bg-danger-dim/50 px-4 py-2 text-[12px] text-danger">{error}</div>
      ) : null}

      {proposal ? (
        <ProposalBar
          proposal={proposal}
          onDismiss={() => setProposal(null)}
          onSaved={(applied) => {
            setProposal(null);
            setToast(applied ? t("ruleSavedApplied", { count: applied }) : t("ruleSaved"));
            router.refresh();
          }}
        />
      ) : null}

      {selected.size > 0 ? (
        <div className="flex items-center gap-2 rounded-lg border border-line bg-panel px-4 py-2">
          <span className="text-[12px] text-muted">{t("selectedCount", { count: selected.size })}</span>
          <Button size="sm" variant="secondary" onClick={approveSelected} disabled={busy !== null}>
            <Check className="h-3.5 w-3.5" />
            {t("approve")}
          </Button>
          <Button size="sm" variant="ghost" onClick={resetSelected} disabled={busy !== null}>
            {tc("reset")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            {tc("clear")}
          </Button>
        </div>
      ) : null}

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full table-fixed text-left text-[12.5px]">
            <colgroup>
              <col className="w-9" />
              <col className="w-[92px]" />
              <col />
              <col className="w-[92px]" />
              <col className="w-[190px]" />
              <col className="w-8" />
            </colgroup>
            <thead className="border-b border-line bg-panel2/60 text-[10px] uppercase tracking-wider text-faint">
              <tr>
                <th className="px-3 py-2">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={() =>
                      setSelected(allSelected ? new Set() : new Set(rows.map((row) => row.id)))
                    }
                    className="h-3.5 w-3.5 accent-accent"
                    aria-label={t("selectAll")}
                  />
                </th>
                <th className="px-3 py-2 font-medium">{tc("date")}</th>
                <th className="px-3 py-2 font-medium">{tc("description")}</th>
                <th className="px-3 py-2 text-right font-medium">{tc("amount")}</th>
                <th className="px-3 py-2 font-medium">{tc("category")}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((row) => (
                <tr key={row.id} className="group transition-colors hover:bg-panel2/40">
                  <td className="px-3 py-2 align-top">
                    <input
                      type="checkbox"
                      checked={selected.has(row.id)}
                      onChange={() => toggle(row.id)}
                      className="h-3.5 w-3.5 accent-accent"
                      aria-label={t("selectRow")}
                    />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 align-top text-muted tnum">
                    {fmt.date(row.postedAt)}
                  </td>
                  <td className="px-3 py-2 align-top">
                    <div className="truncate text-ink">{row.description}</div>
                    <div className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-faint">
                      <Badge tone={statusTone(row.status)}>{statusLabel(tc, row.status)}</Badge>
                      {row.vendor ? <span className="shrink-0">{row.vendor}</span> : null}
                      <span className="truncate">{row.accountLabel}</span>
                    </div>
                  </td>
                  <td
                    className={cn(
                      "whitespace-nowrap px-3 py-2 text-right align-top tnum",
                      row.amountCents < 0 ? "text-ink" : "text-accent",
                    )}
                  >
                    {fmt.money(row.amountCents, row.currency)}
                  </td>
                  <td className="px-3 py-2 align-top">
                    {editing === row.id ? (
                      <CategoryPicker
                        categories={categories}
                        value={row.categoryPath}
                        onChange={(path) => void categorize(row, path)}
                        className="w-full"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setEditing(row.id)}
                        className="block w-full truncate text-left text-muted hover:text-ink"
                      >
                        {row.categoryPath
                          ? row.categoryPath.split(":").slice(1).join(" › ")
                          : t("pickCategory")}
                        {row.confidence != null ? (
                          <span className="ml-1.5 text-[10px] text-faint">{fmt.percent(row.confidence)}</span>
                        ) : null}
                      </button>
                    )}
                  </td>
                  <td className="px-3 py-2 align-top">
                    <button
                      type="button"
                      onClick={() => void remove(row.id)}
                      className="text-faint opacity-0 transition-opacity hover:text-danger group-hover:opacity-100"
                      title={tc("delete")}
                    >
                      {busy === row.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                    </button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-10 text-center text-[13px] text-faint">
                    {t("noMatches")}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="flex items-center justify-between text-[12px] text-faint">
        <span>{t("rowsOnPage", { count: rows.length })}</span>
        <div className="flex items-center gap-2">
          <a
            href={filterQuery(Math.max(1, filters.page - 1))}
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded-md border border-line bg-panel2 px-2",
              filters.page <= 1 && "pointer-events-none opacity-40",
            )}
          >
            <ChevronLeft className="h-3 w-3" /> {t("previous")}
          </a>
          <span className="tnum">{t("page", { page: filters.page })}</span>
          <a
            href={filterQuery(filters.page + 1)}
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded-md border border-line bg-panel2 px-2",
              rows.length < 50 && "pointer-events-none opacity-40",
            )}
          >
            {tc("next")} <ChevronRight className="h-3 w-3" />
          </a>
        </div>
      </div>
    </div>
  );
}
