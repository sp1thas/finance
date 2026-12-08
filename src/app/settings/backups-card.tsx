"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, HardDriveDownload, Loader2, Upload } from "lucide-react";
import { Badge, Button, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { ApiError, postJson } from "@/lib/client";

type SnapshotRow = { name: string; reason: string; bytes: number; createdAt: string };
type Counts = Record<string, { added: number; skipped: number }>;

const size = (bytes: number) =>
  bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} kB`;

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
      setNotice(`Snapshot written: ${snapshot.name}`);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not write the snapshot");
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
      if (!response.ok || !payload?.restored) throw new ApiError(payload?.error ?? `Request failed (${response.status})`);
      const added = Object.entries(payload.restored)
        .filter(([, c]) => c.added > 0)
        .map(([table, c]) => `${c.added} ${table.replace("_", " ")}`);
      setNotice(added.length ? `Added ${added.join(", ")}. Existing rows were left as they were.` : "Nothing new to add.");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not restore the config");
    } finally {
      setBusy(null);
      if (file.current) file.current.value = "";
    }
  };

  return (
    <Card>
      <CardHeader
        title="Backups"
        description="Snapshots are consistent copies of the whole database, safe to take while the app runs. They are written to the backups folder in the data directory."
        actions={
          <Badge>{intervalHours > 0 ? `every ${intervalHours} h, keep ${keep}` : "schedule off"}</Badge>
        }
      />
      <CardBody className="space-y-4">
        {error ? <p className="text-[12px] text-danger">{error}</p> : null}
        {notice ? <p className="text-[12px] text-accent">{notice}</p> : null}

        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={backupNow} disabled={busy !== null}>
            {busy === "backup" ? <Loader2 className="h-4 w-4 animate-spin" /> : <HardDriveDownload className="h-4 w-4" />}
            Back up now
          </Button>
          <a
            href="/api/backup/config"
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-panel2 px-4 text-sm font-medium text-ink hover:border-line-strong"
          >
            <Download className="h-4 w-4" />
            Download config (JSON)
          </a>
          <Button variant="secondary" onClick={() => file.current?.click()} disabled={busy !== null}>
            {busy === "restore" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            Restore config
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
            <p className="px-3 py-2 text-[12px] text-faint">No snapshots yet.</p>
          ) : (
            snapshots.slice(0, 10).map((row) => (
              <div key={row.name} className="flex items-center justify-between gap-3 px-3 py-2 text-[12px]">
                <code className="truncate text-muted">{row.name}</code>
                <span className="shrink-0 text-faint">
                  <Badge>{row.reason}</Badge> {size(row.bytes)} · {new Date(row.createdAt).toLocaleString()}
                </span>
              </div>
            ))
          )}
        </div>

        <p className="text-[11px] leading-relaxed text-faint">
          The config file holds accounts, parsers, rules, your own categories and context; restoring it only adds what is
          missing. To restore a full snapshot, stop the app and run{" "}
          <code className="text-muted">npm run restore -- &lt;snapshot.sqlite&gt;</code>. See docs/backup.md.
        </p>
      </CardBody>
    </Card>
  );
}
