"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, KeyRound, Loader2, Trash2 } from "lucide-react";
import { Badge, Button, Card, CardBody, CardHeader, Field, Input } from "@/components/ui/primitives";
import { ApiError, deleteJson, postJson } from "@/lib/client";

type TokenRow = {
  id: string;
  name: string;
  prefix: string;
  scope: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};
type AuditRow = { id: string; tokenId: string | null; at: string; method: string | null; tool: string | null; status: number };

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "never");

export function McpCard({
  endpoint,
  initialTokens,
  audit,
}: {
  endpoint: string;
  initialTokens: TokenRow[];
  audit: AuditRow[];
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<{ name: string; token: string } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const copy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      setError("Clipboard is blocked by the browser");
    }
  };

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await postJson<{ token: string; record: TokenRow }>("/api/mcp/tokens", { name });
      setFresh({ name: response.record.name, token: response.token });
      setName("");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not create the token");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (row: TokenRow) => {
    if (!window.confirm(`Revoke "${row.name}"? Clients using it stop working immediately.`)) return;
    setError(null);
    try {
      await deleteJson(`/api/mcp/tokens/${row.id}`);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not revoke the token");
    }
  };

  const names = new Map(initialTokens.map((row) => [row.id, row.name]));

  return (
    <Card className="mb-6">
      <CardHeader
        title="MCP endpoint"
        description="Point an MCP client at this URL with a bearer token. The surface is read-only: an advisor can analyse and recommend, never change the ledger. Tokens are stored hashed and shown only once."
        actions={<Badge tone="accent">read-only</Badge>}
      />
      <CardBody className="space-y-4">
        {error ? <p className="text-[12px] text-danger">{error}</p> : null}

        <Field label="Endpoint">
          <div className="flex gap-2">
            <Input readOnly value={endpoint} className="font-mono text-[12px]" />
            <Button variant="secondary" onClick={() => void copy(endpoint, "endpoint")} title="Copy endpoint">
              {copied === "endpoint" ? <Check className="h-4 w-4 text-accent" /> : <Copy className="h-4 w-4" />}
            </Button>
          </div>
        </Field>

        {fresh ? (
          <div className="rounded-lg border border-accent/30 bg-accent-dim/40 p-3 text-[12px]">
            <p className="mb-2 text-ink">
              Token for <strong>{fresh.name}</strong>. Copy it now; it is not shown again.
            </p>
            <div className="flex gap-2">
              <Input readOnly value={fresh.token} className="font-mono text-[12px]" />
              <Button variant="secondary" onClick={() => void copy(fresh.token, "fresh")} title="Copy token">
                {copied === "fresh" ? <Check className="h-4 w-4 text-accent" /> : <Copy className="h-4 w-4" />}
              </Button>
              <Button variant="ghost" onClick={() => setFresh(null)}>Done</Button>
            </div>
            <p className="mt-2 text-faint">
              Example: <code className="text-muted">claude mcp add --transport http pennyloom {endpoint} --header &quot;Authorization: Bearer $TOKEN&quot;</code>
            </p>
          </div>
        ) : null}

        <Field label="New token" hint="One per client, so you can revoke each on its own.">
          <div className="flex gap-2">
            <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Claude Desktop" maxLength={60} />
            <Button variant="primary" onClick={create} disabled={busy || !name.trim()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
              Create
            </Button>
          </div>
        </Field>

        <div className="divide-y divide-line rounded-lg border border-line">
          {initialTokens.length === 0 ? (
            <p className="px-3 py-2 text-[12px] text-faint">No tokens yet.</p>
          ) : (
            initialTokens.map((row) => (
              <div key={row.id} className="flex items-center justify-between gap-3 px-3 py-2 text-[12px]">
                <div>
                  <span className="font-medium text-ink">{row.name}</span>{" "}
                  <code className="text-faint">{row.prefix}…</code>{" "}
                  {row.revokedAt ? <Badge tone="warn">revoked</Badge> : <Badge>{row.scope}</Badge>}
                  <div className="text-[11px] text-faint">
                    created {when(row.createdAt)} · last used {when(row.lastUsedAt)}
                  </div>
                </div>
                {row.revokedAt ? null : (
                  <Button variant="ghost" onClick={() => void revoke(row)} title="Revoke token">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            ))
          )}
        </div>

        {audit.length > 0 ? (
          <div>
            <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-faint">Recent calls</p>
            <ul className="space-y-0.5 text-[11px] text-muted">
              {audit.map((row) => (
                <li key={row.id}>
                  {when(row.at)} · {row.tokenId ? (names.get(row.tokenId) ?? "revoked token") : "no valid token"} ·{" "}
                  {row.tool ?? row.method ?? "-"} · {row.status}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}
