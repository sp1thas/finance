"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  FileText,
  Loader2,
  Sparkles,
  Trash2,
  Undo2,
  UploadCloud,
} from "lucide-react";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  Select,
  Textarea,
} from "@/components/ui/primitives";
import { ApiError, deleteJson, postForm, postJson } from "@/lib/client";
import { useAiPreflight } from "@/components/ai-preflight";
import { cn } from "@/lib/cn";
import { money, displayDate, plural } from "@/lib/format";
import { CSV_ENCODINGS, CSV_ENCODING_LABELS, type CsvEncoding } from "@/lib/ingest/encodings";
import { describeSpec, delimiterLabel } from "@/lib/parser/describe";
import { StatementBalancesEditor } from "@/app/accounts/statement-balances";

type AccountOption = { id: string; org: string; person: string; type: string; currency: string; isDemo?: boolean };

type Preview = {
  header: string[];
  transactions: {
    rowNumber: number;
    postedAt: string;
    description: string;
    counterparty: string;
    amountCents: number;
    currency: string;
  }[];
  anomalies: { kind: string; message: string; sample?: string }[];
  stats: { dataRows: number; parsed: number; skipped: number; badDate: number; badAmount: number };
};

type Analysis = {
  duplicate: boolean;
  alreadyImported: boolean;
  statementId: string;
  accountId: string;
  filename: string;
  source?: "csv" | "xlsx";
  sheetName?: string | null;
  sheets?: string[];
  encoding?: string | null;
  header: string[];
  signature: string;
  guess: {
    spec: unknown;
    confidence: "high" | "low";
    notes: string[];
    sampleRows: string[][];
  };
  approvedParser: { id: string; version: number; prompt: string; spec: unknown; imported?: boolean } | null;
};

type ImportResult = {
  report: {
    total: number;
    added: number;
    exactDuplicates: number;
    tombstoned: number;
    ruleMatched: number;
    memorySuggested: number;
    suspects: { transactionId: string; description: string; amountCents: number; existingDescription: string }[];
    anomalies: { message: string }[];
  };
  version: number;
  balances: { openingCents: number | null; closingCents: number | null; source: string | null };
};

type Step = "context" | "parser" | "done";

type SourceOptions = { sheet?: string; encoding?: CsvEncoding };

export function ImportWizard({ accounts, hasKey }: { accounts: AccountOption[]; hasKey: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("context");
  const [accountList, setAccountList] = useState(accounts);
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [creatingAccount, setCreatingAccount] = useState(accounts.length === 0);
  const [org, setOrg] = useState("Eurobank");
  const [person, setPerson] = useState("alex");
  const [type, setType] = useState("trexon");
  const [currency, setCurrency] = useState("EUR");
  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState("");
  const [dragging, setDragging] = useState(false);

  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [prompt, setPrompt] = useState("");
  const [specText, setSpecText] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [specError, setSpecError] = useState<string | null>(null);
  const [showSpec, setShowSpec] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [encoding, setEncoding] = useState<CsvEncoding>("auto");
  const [confirmUndo, setConfirmUndo] = useState(false);

  const [busy, setBusy] = useState<string | null>(null);
  const preflight = useAiPreflight();
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const spec = useMemo(() => {
    try {
      return JSON.parse(specText) as Parameters<typeof describeSpec>[0];
    } catch {
      return null;
    }
  }, [specText]);

  const runPreview = useCallback(async (statementId: string, nextSpec: unknown) => {
    const response = await postJson<Preview>("/api/parsers/preview", { statementId, spec: nextSpec });
    setPreview(response);
    return response;
  }, []);

  const analyze = useCallback(async (options: SourceOptions = {}) => {
    if (!file) {
      setError("Choose a CSV file first");
      return;
    }
    setBusy("analyze");
    setError(null);
    try {
      let targetAccount = accountId;
      if (creatingAccount) {
        const created = await postJson<{ account: AccountOption }>("/api/accounts", {
          org,
          person,
          type,
          currency,
        });
        targetAccount = created.account.id;
        setAccountId(targetAccount);
        setAccountList((current) =>
          current.some((account) => account.id === created.account.id) ? current : [...current, created.account],
        );
      }

      const form = new FormData();
      form.append("file", file);
      form.append("accountId", targetAccount);
      if (options.sheet) form.append("sheet", options.sheet);
      form.append("encoding", options.encoding ?? "auto");
      // Re-reading with another sheet or encoding replaces the upload that was not imported.
      if (analysis) form.append("replaceStatementId", analysis.statementId);
      const response = await postForm<Analysis>("/api/statements", form);
      setAnalysis(response);

      const initialSpec = response.approvedParser?.spec ?? response.guess.spec;
      setSpecText(JSON.stringify(initialSpec, null, 2));
      setPrompt(
        response.approvedParser?.prompt ??
          describeSpec(initialSpec as Parameters<typeof describeSpec>[0]),
      );
      setWarnings([]);
      setStep("parser");
      await runPreview(response.statementId, initialSpec);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not read that file");
    } finally {
      setBusy(null);
    }
  }, [accountId, analysis, creatingAccount, file, org, person, type, currency, runPreview]);

  const refine = useCallback(async () => {
    if (!analysis) return;
    setBusy("refine");
    setError(null);
    try {
      const response = await postJson<{
        prompt: string;
        spec: unknown;
        warnings: string[];
        preview: Preview;
        model: string;
      }>("/api/parsers/generate", { statementId: analysis.statementId, notes });
      setPrompt(response.prompt);
      setSpecText(JSON.stringify(response.spec, null, 2));
      setPreview(response.preview);
      setWarnings([...response.warnings, `Written by ${response.model}`]);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The model could not write a parser");
    } finally {
      setBusy(null);
    }
  }, [analysis, notes]);

  const reparse = useCallback(async () => {
    if (!analysis) return;
    setBusy("preview");
    setSpecError(null);
    try {
      const parsed = JSON.parse(specText);
      await runPreview(analysis.statementId, parsed);
    } catch (caught) {
      setSpecError(caught instanceof Error ? caught.message : "Invalid JSON");
    } finally {
      setBusy(null);
    }
  }, [analysis, specText, runPreview]);

  const doImport = useCallback(async () => {
    if (!analysis) return;
    setBusy("import");
    setError(null);
    try {
      const parsed = JSON.parse(specText);
      const response = await postJson<ImportResult>("/api/import", {
        statementId: analysis.statementId,
        prompt,
        spec: parsed,
      });
      setResult(response);
      setStep("done");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Import failed");
    } finally {
      setBusy(null);
    }
  }, [analysis, prompt, specText, router]);

  const undoImport = useCallback(async () => {
    if (!analysis) return;
    setBusy("undo");
    setError(null);
    try {
      await deleteJson(`/api/statements/${analysis.statementId}`);
      setConfirmUndo(false);
      setStep("context");
      setAnalysis(null);
      setResult(null);
      setPreview(null);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not undo the import");
    } finally {
      setBusy(null);
    }
  }, [analysis, router]);

  const reset = () => {
    setStep("context");
    setEncoding("auto");
    setConfirmUndo(false);
    setFile(null);
    setAnalysis(null);
    setPrompt("");
    setSpecText("");
    setPreview(null);
    setResult(null);
    setError(null);
    setWarnings([]);
    setNotes("");
  };

  const blocking = preview?.anomalies.some((anomaly) =>
    ["missing-column", "no-rows", "too-many-bad-rows"].includes(anomaly.kind),
  );

  return (
    <div className="space-y-6">
      {preflight.panel}
      <ol className="flex flex-wrap items-center gap-2 text-[12px] text-faint">
        {(["context", "parser", "done"] as Step[]).map((item, index) => {
          const active = item === step;
          const complete = (item === "context" && step !== "context") || (item === "parser" && step === "done");
          return (
            <li key={item} className="flex items-center gap-2">
              <span
                className={cn(
                  "grid h-5 w-5 place-items-center rounded-full border text-[11px]",
                  active && "border-accent/50 bg-accent-dim text-accent",
                  complete && "border-accent/30 bg-accent-dim/60 text-accent",
                  !active && !complete && "border-line bg-panel2",
                )}
              >
                {complete ? <Check className="h-3 w-3" /> : index + 1}
              </span>
              <span className={cn("capitalize", active && "text-ink")}>
                {item === "context" ? "Account & file" : item === "parser" ? "Parser" : "Imported"}
              </span>
              {index < 2 ? <span className="mx-1 h-px w-6 bg-line" /> : null}
            </li>
          );
        })}
      </ol>

      {error ? (
        <div className="flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger-dim/60 px-4 py-3 text-[13px] text-danger">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {step === "context" ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
          <Card>
            <CardHeader title="Which account is this?" description="Organisation, person and account type travel with every transaction." />
            <CardBody className="space-y-4">
              {!creatingAccount && accountList.length > 0 ? (
                <>
                  <Field label="Existing account">
                    <Select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
                      {accountList.map((account) => (
                        <option key={account.id} value={account.id}>
                          {account.org} · {account.person} · {account.type} ({account.currency})
                          {account.isDemo ? " · demo" : ""}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <button
                    type="button"
                    className="text-[12px] text-accent hover:underline"
                    onClick={() => setCreatingAccount(true)}
                  >
                    + New account
                  </button>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Organisation">
                      <Input value={org} onChange={(event) => setOrg(event.target.value)} placeholder="Eurobank" />
                    </Field>
                    <Field label="Person">
                      <Input value={person} onChange={(event) => setPerson(event.target.value)} placeholder="alex" />
                    </Field>
                    <Field label="Account type">
                      <Input value={type} onChange={(event) => setType(event.target.value)} placeholder="trexon" />
                    </Field>
                    <Field label="Currency">
                      <Input value={currency} onChange={(event) => setCurrency(event.target.value)} placeholder="EUR" />
                    </Field>
                  </div>
                  {accountList.length > 0 ? (
                    <button
                      type="button"
                      className="text-[12px] text-muted hover:text-ink"
                      onClick={() => setCreatingAccount(false)}
                    >
                      Use an existing account instead
                    </button>
                  ) : null}
                </>
              )}

              <Field
                label="Notes for the parser (optional)"
                hint="Anything the file does not say out loud. Greek dates, a fee column, rows to ignore."
              >
                <Textarea
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Amounts use a decimal comma. Ignore anything after the ΣΥΝΟΛΟ row."
                  className="min-h-20"
                />
              </Field>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="The statement"
              description="CSV or XLSX. A spreadsheet starts on its first non-empty sheet and you can pick another after analysing. The file is converted to CSV and stored with the ledger, so every import is reproducible."
            />
            <CardBody className="space-y-4">
              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragging(false);
                  const dropped = event.dataTransfer.files?.[0];
                  if (dropped) setFile(dropped);
                }}
                onClick={() => fileInput.current?.click()}
                className={cn(
                  "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center transition-colors",
                  dragging ? "border-accent/60 bg-accent-dim/20" : "border-line hover:border-line-strong hover:bg-panel2/40",
                )}
              >
                <UploadCloud className="h-6 w-6 text-faint" />
                {file ? (
                  <>
                    <span className="text-[13px] font-medium text-ink">{file.name}</span>
                    <span className="text-[12px] text-faint">{Math.round(file.size / 1024)} KB</span>
                  </>
                ) : (
                  <>
                    <span className="text-[13px] text-ink">Drop a CSV or Excel file here</span>
                    <span className="text-[12px] text-faint">.csv, .xlsx, .xlsm · the original stays untouched</span>
                  </>
                )}
                <input
                  ref={fileInput}
                  type="file"
                  accept=".csv,.xlsx,.xlsm,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel.sheet.macroEnabled.12"
                  className="hidden"
                  onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                />
              </div>

              <div className="rounded-lg border border-line bg-panel2/50 px-3 py-2.5 text-[12px] leading-relaxed text-muted">
                Dedup runs on a stable id per row, so re-importing an overlapping statement adds only what is new.
              </div>

              <Button variant="primary" onClick={() => analyze({ encoding })} disabled={busy !== null || !file} className="w-full">
                {busy === "analyze" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
                Analyze file
              </Button>
            </CardBody>
          </Card>
        </div>
      ) : null}

      {step === "parser" && analysis && preview ? (
        <div className="space-y-4">
          {analysis.duplicate ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-warn/30 bg-warn-dim/50 px-4 py-3 text-[13px] text-warn">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                This exact file was uploaded before
                {analysis.alreadyImported ? ", and its rows are already in the ledger." : ", but it was not imported."}
              </span>
            </div>
          ) : null}

          {analysis.source === "csv" || (analysis.sheets?.length ?? 0) > 1 ? (
            <div className="flex flex-wrap items-end gap-4 rounded-xl border border-line bg-panel px-4 py-3">
              {analysis.source === "xlsx" ? (
                <Field label="Sheet" hint="Only this sheet is read; the rest of the workbook is ignored." className="min-w-56">
                  <Select
                    value={analysis.sheetName ?? ""}
                    disabled={busy !== null}
                    onChange={(event) => analyze({ sheet: event.target.value })}
                  >
                    {(analysis.sheets ?? []).map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : (
                <Field
                  label="Encoding"
                  hint={
                    encoding === "auto" && analysis.encoding
                      ? `Detected ${analysis.encoding}. Pick another if letters look wrong in the preview.`
                      : "Pick another if letters look wrong in the preview."
                  }
                  className="min-w-56"
                >
                  <Select
                    value={encoding}
                    disabled={busy !== null}
                    onChange={(event) => {
                      const next = event.target.value as CsvEncoding;
                      setEncoding(next);
                      void analyze({ encoding: next });
                    }}
                  >
                    {CSV_ENCODINGS.map((value) => (
                      <option key={value} value={value}>
                        {CSV_ENCODING_LABELS[value]}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {busy === "analyze" ? <Loader2 className="mb-2 h-4 w-4 animate-spin text-faint" /> : null}
            </div>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <Card>
              <CardHeader
                title="Parser prompt"
                description="The prose is the source of truth. The JSON below it is what runs."
                actions={
                  analysis.approvedParser ? (
                    <Badge tone="accent">
                      {analysis.approvedParser.imported ? "Imported parser" : "Reused"} v{analysis.approvedParser.version}
                    </Badge>
                  ) : (
                    <Badge tone={analysis.guess.confidence === "high" ? "info" : "warn"}>
                      {analysis.guess.confidence} guess
                    </Badge>
                  )
                }
              />
              <CardBody className="space-y-3">
                <Textarea
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  className="min-h-36 font-mono text-[12px] leading-relaxed"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="secondary" onClick={() =>
                      analysis
                        ? void preflight.ask({
                            url: "/api/parsers/generate",
                            body: { statementId: analysis.statementId, notes },
                            label: "Write the parser",
                            onRun: () => void refine(),
                            onError: setError,
                          })
                        : undefined
                    }
                    disabled={busy !== null || !hasKey || preflight.checking}
                  >
                    {busy === "refine" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    Refine with AI
                  </Button>
                  {!hasKey ? <span className="text-[11px] text-faint">Needs a key in Settings</span> : null}
                  <Button size="sm" variant="ghost" onClick={() => setShowSpec((value) => !value)}>
                    {showSpec ? "Hide spec" : "Edit spec"}
                  </Button>
                </div>

                {showSpec ? (
                  <div className="space-y-2">
                    <Textarea
                      value={specText}
                      onChange={(event) => setSpecText(event.target.value)}
                      className="min-h-56 font-mono text-[11px] leading-relaxed"
                      spellCheck={false}
                    />
                    <div className="flex items-center gap-2">
                      <Button size="sm" variant="secondary" onClick={reparse} disabled={busy !== null}>
                        {busy === "preview" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                        Re-parse
                      </Button>
                      {specError ? <span className="text-[11px] text-danger">{specError}</span> : null}
                    </div>
                  </div>
                ) : null}

                {spec ? (
                  <div className="flex flex-wrap gap-1.5 text-[11px] text-muted">
                    <Badge>{delimiterLabel(spec.delimiter)}</Badge>
                    <Badge>{spec.dateFormat}</Badge>
                    <Badge>{spec.decimalFormat === "comma" ? "decimal comma" : "decimal dot"}</Badge>
                    {spec.statusFilter?.keep?.length ? <Badge>{spec.statusFilter.keep.join("/")}</Badge> : null}
                  </div>
                ) : null}

                {warnings.length > 0 ? (
                  <ul className="space-y-1 rounded-lg border border-warn/20 bg-warn-dim/30 px-3 py-2 text-[11px] leading-relaxed text-warn">
                    {warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                ) : null}
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="Preview"
                description={`${plural(preview.stats.parsed, "transaction")} parsed from ${plural(preview.stats.dataRows, "row")}.`}
                actions={
                  <Badge tone={blocking ? "danger" : "accent"}>{blocking ? "blocked" : "ready"}</Badge>
                }
              />
              <CardBody className="space-y-3">
                {preview.anomalies.length > 0 ? (
                  <ul className="space-y-1 rounded-lg border border-warn/20 bg-warn-dim/30 px-3 py-2 text-[11px] leading-relaxed text-warn">
                    {preview.anomalies.map((anomaly) => (
                      <li key={`${anomaly.kind}-${anomaly.message}`}>
                        {anomaly.message}
                        {anomaly.sample ? <span className="text-warn/70"> ({anomaly.sample})</span> : null}
                      </li>
                    ))}
                  </ul>
                ) : null}

                <div className="overflow-hidden rounded-lg border border-line">
                  <table className="w-full text-left text-[12px]">
                    <thead className="bg-panel2 text-[10px] uppercase tracking-wider text-faint">
                      <tr>
                        <th className="px-3 py-2 font-medium">Date</th>
                        <th className="px-3 py-2 font-medium">Description</th>
                        <th className="px-3 py-2 text-right font-medium">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {preview.transactions.slice(0, 10).map((transaction) => (
                        <tr key={`${transaction.rowNumber}-${transaction.description}`}>
                          <td className="whitespace-nowrap px-3 py-2 text-muted tnum">
                            {displayDate(transaction.postedAt)}
                          </td>
                          <td className="max-w-[220px] truncate px-3 py-2 text-ink">
                            {transaction.description}
                          </td>
                          <td
                            className={cn(
                              "whitespace-nowrap px-3 py-2 text-right tnum",
                              transaction.amountCents < 0 ? "text-ink" : "text-accent",
                            )}
                          >
                            {money(transaction.amountCents, transaction.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex items-center justify-between text-[11px] text-faint">
                  <span>
                    {preview.stats.skipped} skipped · {preview.stats.badDate} bad dates · {preview.stats.badAmount} bad
                    amounts
                  </span>
                  <span>{preview.stats.parsed} kept</span>
                </div>
              </CardBody>
            </Card>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-3">
            <Button variant="ghost" onClick={reset}>
              <ArrowLeft className="h-4 w-4" />
              Start over
            </Button>
            <div className="flex items-center gap-2">
              <span className="hidden text-[12px] text-faint sm:inline">
                {analysis.filename}
                {analysis.sheetName ? ` · sheet “${analysis.sheetName}”` : ""}
              </span>
              <Button
                variant="primary"
                onClick={doImport}
                disabled={busy !== null || blocking || prompt.trim().length === 0 || (analysis.duplicate && analysis.alreadyImported)}
              >
                {busy === "import" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                Approve parser & import
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {step === "done" && result ? (
        <Card>
          <CardHeader
            title="Imported"
            description={`Parser v${result.version} is now approved for this account and header shape.`}
            actions={<Badge tone="accent">done</Badge>}
          />
          <CardBody className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-4">
              {[
                { label: "New", value: result.report.added, tone: "text-accent" },
                { label: "Exact duplicates", value: result.report.exactDuplicates, tone: "text-ink" },
                { label: "Matched by rules", value: result.report.ruleMatched, tone: "text-ink" },
                { label: "Merchant memory", value: result.report.memorySuggested, tone: "text-ink" },
              ].map((item) => (
                <div key={item.label} className="rounded-lg border border-line bg-panel2/40 px-4 py-3">
                  <div className="text-[11px] uppercase tracking-wider text-faint">{item.label}</div>
                  <div className={cn("mt-1 text-xl font-semibold tnum", item.tone)}>{item.value}</div>
                </div>
              ))}
            </div>

            {analysis ? (
              <div className="space-y-1.5 rounded-lg border border-line bg-panel2/40 px-4 py-3">
                <div className="text-[11px] uppercase tracking-wider text-faint">Statement balances (optional)</div>
                <p className="text-[12px] leading-relaxed text-faint">
                  Opening and closing balance as printed by the bank. Accounts checks that the transactions add up.
                </p>
                <StatementBalancesEditor
                  statementId={analysis.statementId}
                  currency={accounts.find((account) => account.id === analysis.accountId)?.currency ?? currency}
                  initial={result.balances}
                  startOpen={result.balances.openingCents === null && result.balances.closingCents === null}
                />
              </div>
            ) : null}

            {result.report.tombstoned > 0 ? (
              <p className="text-[11px] leading-relaxed text-faint">
                {plural(result.report.tombstoned, "row")} skipped: you deleted {result.report.tombstoned === 1 ? "it" : "them"} here
                before, and a re-import does not resurrect a deleted transaction.
              </p>
            ) : null}

            {result.report.suspects.length > 0 ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-[12px] font-medium text-warn">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {result.report.suspects.length} possible duplicates kept for you to decide
                </div>
                <ul className="divide-y divide-line rounded-lg border border-line">
                  {result.report.suspects.slice(0, 6).map((suspect) => (
                    <li key={suspect.transactionId} className="flex items-center justify-between gap-3 px-3 py-2 text-[12px]">
                      <span className="min-w-0 truncate text-ink">{suspect.description}</span>
                      <span className="whitespace-nowrap text-faint">
                        already had “{suspect.existingDescription.slice(0, 34)}”
                      </span>
                      <span className="tnum text-muted">{money(suspect.amountCents)}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-[11px] leading-relaxed text-faint">
                  They were imported because same-day, same-amount rows can be genuinely repeated purchases. Delete the
                  stray one from Transactions.
                </p>
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <ButtonLink href="/review" variant="primary">
                Review {result.report.added} new transactions
              </ButtonLink>
              <ButtonLink href="/transactions">Open transactions</ButtonLink>
              <Button variant="ghost" onClick={reset}>
                Import another
              </Button>
              {confirmUndo ? (
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-[12px] text-muted">
                    Delete this statement and its {plural(result.report.added, "transaction")}?
                  </span>
                  <Button variant="danger" size="sm" onClick={undoImport} disabled={busy !== null}>
                    {busy === "undo" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                    Yes, undo
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setConfirmUndo(false)} disabled={busy !== null}>
                    Cancel
                  </Button>
                </span>
              ) : (
                <Button variant="ghost" onClick={() => setConfirmUndo(true)}>
                  <Undo2 className="h-4 w-4" />
                  Undo import
                </Button>
              )}
            </div>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
