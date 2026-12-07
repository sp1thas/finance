"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Eye, EyeOff, Loader2, RefreshCw } from "lucide-react";
import { Badge, Button, Card, CardBody, CardHeader, Field, Input } from "@/components/ui/primitives";
import { ApiError, postJson } from "@/lib/client";
import { cn } from "@/lib/cn";

export function McpCard({ endpoint, initialToken }: { endpoint: string; initialToken: string }) {
  const router = useRouter();
  const [token, setToken] = useState(initialToken);
  const [reveal, setReveal] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);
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

  const rotate = async () => {
    if (!window.confirm("Rotate the token? Any client using the old one stops working.")) return;
    setRotating(true);
    setError(null);
    try {
      const response = await postJson<{ token: string }>("/api/mcp/token", {});
      setToken(response.token);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not rotate the token");
    } finally {
      setRotating(false);
    }
  };

  return (
    <Card className="mb-6">
      <CardHeader
        title="MCP endpoint"
        description="Point an MCP client at this URL with the bearer token. The surface is read-only: an advisor can analyse and recommend, never change the ledger."
        actions={<Badge tone="accent">read-only</Badge>}
      />
      <CardBody className="space-y-3">
        {error ? <p className="text-[12px] text-danger">{error}</p> : null}

        <Field label="Endpoint">
          <div className="flex gap-2">
            <Input readOnly value={endpoint} className="font-mono text-[12px]" />
            <Button variant="secondary" onClick={() => void copy(endpoint, "endpoint")} title="Copy endpoint">
              {copied === "endpoint" ? <Check className="h-4 w-4 text-accent" /> : <Copy className="h-4 w-4" />}
            </Button>
          </div>
        </Field>

        <Field label="Bearer token" hint="Send it as Authorization: Bearer <token>.">
          <div className="flex gap-2">
            <Input
              readOnly
              type={reveal ? "text" : "password"}
              value={token}
              className={cn("font-mono text-[12px]")}
            />
            <Button variant="secondary" onClick={() => setReveal((value) => !value)} title="Reveal">
              {reveal ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
            <Button variant="secondary" onClick={() => void copy(token, "token")} title="Copy token">
              {copied === "token" ? <Check className="h-4 w-4 text-accent" /> : <Copy className="h-4 w-4" />}
            </Button>
            <Button variant="ghost" onClick={rotate} disabled={rotating} title="Rotate token">
              {rotating ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            </Button>
          </div>
        </Field>

        <p className="text-[11px] leading-relaxed text-faint">
          Example: <code className="text-muted">claude mcp add --transport http ledger {endpoint} --header &quot;Authorization: Bearer $TOKEN&quot;</code>
        </p>
      </CardBody>
    </Card>
  );
}
