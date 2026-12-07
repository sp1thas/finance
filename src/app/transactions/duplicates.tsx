"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2, X } from "lucide-react";
import { Badge, Button, Card, CardHeader, EmptyState } from "@/components/ui/primitives";
import { ApiError, deleteJson } from "@/lib/client";
import { displayDate, money, statusTone } from "@/lib/format";

export type DupRow = {
  id: string;
  accountId: string;
  accountLabel: string;
  postedAt: string;
  amountCents: number;
  currency: string;
  description: string;
  vendor: string | null;
  categoryPath: string | null;
  status: string;
  createdAt: string;
  statementId: string | null;
  sourceRow: number | null;
};

export type DupGroup = {
  key: string;
  accountId: string;
  postedAt: string;
  amountCents: number;
  keepId: string;
  identicalText: boolean;
  rows: DupRow[];
};

export function DuplicatesPanel({ groups }: { groups: DupGroup[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const extras = groups.reduce((total, group) => total + group.rows.length - 1, 0);

  const remove = async (row: DupRow) => {
    if (!window.confirm("Delete this duplicate? The statement stays, so re-importing it would bring the row back.")) {
      return;
    }
    setBusy(row.id);
    setError(null);
    try {
      await deleteJson(`/api/transactions/${row.id}`);
      setToast("Duplicate deleted");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not delete the row");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="mb-4">
      <CardHeader
        title={`Possible duplicates · ${groups.length}`}
        description={`Same account, same day, same amount. Keep one and delete the rest. Scans the most recent 5,000 rows that match your filters.`}
        actions={<Badge tone={extras > 0 ? "warn" : "accent"}>{extras} extra rows</Badge>}
      />

      {error ? (
        <div className="flex items-center justify-between gap-3 border-b border-line bg-danger-dim/40 px-5 py-2 text-[12px] text-danger">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}
      {toast ? (
        <div className="border-b border-line bg-accent-dim/40 px-5 py-2 text-[12px] text-accent">{toast}</div>
      ) : null}

      {groups.length === 0 ? (
        <div className="px-5 py-4">
          <EmptyState
            title="No duplicate candidates"
            description="Nothing in this filtered range shares an account, a day and an amount. Widen the filters or clear the search to scan more."
          />
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {groups.map((group) => (
            <li key={group.key} className="px-5 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[12px] text-ink tnum">{displayDate(group.postedAt)}</span>
                <span className="text-[12px] text-ink tnum">{money(group.amountCents, group.rows[0].currency)}</span>
                <span className="text-[11px] text-faint">{group.rows[0].accountLabel}</span>
                <Badge tone={group.identicalText ? "danger" : "warn"}>
                  {group.identicalText ? "identical text" : "different text"}
                </Badge>
                <span className="text-[11px] text-faint">{group.rows.length} rows</span>
              </div>

              <div className="mt-2 overflow-hidden rounded-lg border border-line">
                <table className="w-full text-left text-[11.5px]">
                  <tbody className="divide-y divide-line">
                    {group.rows.map((row) => {
                      const keep = row.id === group.keepId;
                      return (
                        <tr key={row.id} className={keep ? "bg-panel2/40" : undefined}>
                          <td className="max-w-[320px] px-3 py-1.5">
                            <div className="truncate text-ink">{row.description}</div>
                            <div className="truncate text-[10px] text-faint">
                              {row.vendor ?? "—"}
                              {row.sourceRow != null ? ` · row ${row.sourceRow}` : ""}
                            </div>
                          </td>
                          <td className="max-w-[200px] px-3 py-1.5">
                            <div className="truncate text-muted">
                              {row.categoryPath ? row.categoryPath.split(":").slice(1).join(" › ") : "uncategorised"}
                            </div>
                          </td>
                          <td className="px-3 py-1.5">
                            <Badge tone={statusTone(row.status)}>{row.status}</Badge>
                          </td>
                          <td className="whitespace-nowrap px-3 py-1.5 text-right">
                            {keep ? (
                              <span className="text-[10px] uppercase tracking-wider text-accent">keep</span>
                            ) : (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => void remove(row)}
                                disabled={busy !== null}
                                title="Delete this duplicate"
                              >
                                {busy === row.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="h-3.5 w-3.5" />
                                )}
                                Delete
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
