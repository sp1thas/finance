"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { Button, Card, CardBody, CardHeader, Input, Select } from "@/components/ui/primitives";
import { ApiError, postJson } from "@/lib/client";

const MAX_BYTES = 64 * 1024;

/** Adds a shared parser file (prompt and spec) to one of the accounts, as a draft. */
export function ImportParserCard({ accounts }: { accounts: { id: string; label: string }[] }) {
  const router = useRouter();
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const submit = async () => {
    if (!file || !accountId) return;
    setMessage(null);
    if (file.size > MAX_BYTES) {
      setMessage({ text: "Parser files are limited to 64 KB", error: true });
      return;
    }
    setBusy(true);
    try {
      const content = await file.text();
      const result = await postJson<{ parser: { version: number } }>("/api/parsers/import", { accountId, content });
      setMessage({
        text: `Imported as draft v${result.parser.version}. The import wizard offers it for the next matching file.`,
        error: false,
      });
      setFile(null);
      router.refresh();
    } catch (caught) {
      setMessage({ text: caught instanceof ApiError ? caught.message : "Could not import the parser file", error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Import a parser file"
        description="A JSON file exported from Pennyloom or taken from the parsers folder of the repository. It is checked before anything is stored."
      />
      <CardBody className="flex flex-wrap items-end gap-3">
        <label className="min-w-56 text-[12px] text-faint">
          Account
          <Select className="mt-1" value={accountId} onChange={(event) => setAccountId(event.target.value)}>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.label}
              </option>
            ))}
          </Select>
        </label>
        <label className="min-w-56 text-[12px] text-faint">
          Parser file (.json)
          <Input
            className="mt-1 pt-1.5"
            type="file"
            accept="application/json,.json"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </label>
        <Button variant="primary" onClick={submit} disabled={busy || !file || !accountId}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          Import
        </Button>
        {message ? (
          <p className={message.error ? "w-full text-[12px] text-danger" : "w-full text-[12px] text-faint"}>
            {message.text}
          </p>
        ) : null}
      </CardBody>
    </Card>
  );
}
