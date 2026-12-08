"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, HardDriveDownload, Loader2, Upload } from "lucide-react";
import { Badge, Button, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { ApiError, postJson } from "@/lib/client";
import { useFormat, useT } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n/translate";

const RESTORE_COMMAND = "npm run restore -- <snapshot.sqlite>";

type SnapshotRow = { name: string; reason: string; bytes: number; createdAt: string };
type Counts = Record<string, { added: number; skipped: number }>;

const REASONS: Record<string, MessageKey<"settings">> = {
  manual: "reason.manual",
  scheduled: "reason.scheduled",
  "pre-migration": "reason.pre-migration",
  "pre-restore": "reason.pre-restore",
};

const RESTORED: Record<string, MessageKey<"settings">> = {
  accounts: "restored.accounts",
  categories: "restored.categories",
  parsers: "restored.parsers",
  rules: "restored.rules",
  person_context: "restored.person_context",
  household_context: "restored.household_context",
  budgets: "restored.budgets",
};

export function BackupsCard({
  snapshots,
  intervalHours,
  keep,
}: {
  snapshots: SnapshotRow[];
  intervalHours: number;
  keep: number;
}) {
  const router = useRouter();
  const t = useT("settings");
  const fmt = useFormat();
  const size = (bytes: number) =>
    bytes >= 1_000_000 ? `${fmt.number(bytes / 1_000_000, 1)} MB` : `${fmt.number(Math.max(1, Math.round(bytes / 1000)))} kB`;
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"backup" | "restore" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const backupNow = async () => {
    setBusy("backup");
    setError(null);
    setNotice(null);
    try {
      const { snapshot } = await postJson<{ snapshot: SnapshotRow }>("/api/backup", {});
      setNotice(t("snapshotWritten", { name: snapshot.name }));
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("snapshotFailed"));
    } finally {
      setBusy(null);
    }
  };

  const restoreConfig = async (picked: File | undefined) => {
    if (!picked) return;
    setBusy("restore");
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/backup/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: await picked.text(),
      });
      const payload = (await response.json().catch(() => null)) as { restored?: Counts; error?: string } | null;
      if (!response.ok || !payload?.restored) throw new ApiError(payload?.error ?? t("requestFailed", { status: response.status }));
      const added = Object.entries(payload.restored)
        .filter(([, c]) => c.added > 0)
        .map(([table, c]) => (RESTORED[table] ? t(RESTORED[table], { count: c.added }) : `${c.added} ${table}`));
      setNotice(added.length ? t("restoreAdded", { items: added.join(", ") }) : t("restoreNothing"));
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("restoreFailed"));
    } finally {
      setBusy(null);
      if (file.current) file.current.value = "";
    }
  };

  return (
    <Card>
      <CardHeader
        title={t("backupsTitle")}
        description={t("backupsDescription")}
        actions={
          <Badge>{intervalHours > 0 ? t("schedule", { hours: intervalHours, keep }) : t("scheduleOff")}</Badge>
        }
      />
      <CardBody className="space-y-4">
        {error ? <p className="text-[12px] text-danger">{error}</p> : null}
        {notice ? <p className="text-[12px] text-accent">{notice}</p> : null}

        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={backupNow} disabled={busy !== null}>
            {busy === "backup" ? <Loader2 className="h-4 w-4 animate-spin" /> : <HardDriveDownload className="h-4 w-4" />}
            {t("backUpNow")}
          </Button>
          <a
            href="/api/backup/config"
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-panel2 px-4 text-sm font-medium text-ink hover:border-line-strong"
          >
            <Download className="h-4 w-4" />
            {t("downloadConfig")}
          </a>
          <Button variant="secondary" onClick={() => file.current?.click()} disabled={busy !== null}>
            {busy === "restore" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            {t("restoreConfig")}
          </Button>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => void restoreConfig(event.target.files?.[0])}
          />
        </div>

        <div className="divide-y divide-line rounded-lg border border-line">
          {snapshots.length === 0 ? (
            <p className="px-3 py-2 text-[12px] text-faint">{t("noSnapshots")}</p>
          ) : (
            snapshots.slice(0, 10).map((row) => (
              <div key={row.name} className="flex items-center justify-between gap-3 px-3 py-2 text-[12px]">
                <code className="truncate text-muted">{row.name}</code>
                <span className="shrink-0 text-faint">
                  <Badge>{REASONS[row.reason] ? t(REASONS[row.reason]) : row.reason}</Badge> {size(row.bytes)} ·{" "}
                  {fmt.dateTime(row.createdAt)}
                </span>
              </div>
            ))
          )}
        </div>

        <p className="text-[11px] leading-relaxed text-faint">
          {t.rich("backupsNote", { command: <code className="text-muted">{RESTORE_COMMAND}</code> })}
        </p>
      </CardBody>
    </Card>
  );
}
