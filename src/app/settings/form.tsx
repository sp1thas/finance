"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, KeyRound, Loader2, Trash2 } from "lucide-react";
import { Badge, Button, Card, CardBody, CardHeader, Field, Input, Select } from "@/components/ui/primitives";
import { ApiError, patchJson } from "@/lib/client";
import { TASK_LABELS, type ModelTask } from "@/lib/config";
import { ENDPOINT_PRESETS, OPENROUTER_BASE_URL } from "@/lib/ai/endpoint";

export type SettingsState = {
  models: Record<ModelTask, string>;
  apiKey: string;
  baseUrl: string;
  appName: string;
  autoAccept: boolean;
  autoAcceptThreshold: number;
  reviewBatchSize: number;
  redactBeforeSending: boolean;
};

export function SettingsForm({
  initial,
  models,
  envKey,
  modelsError,
  effectiveBaseUrl,
  openRouter,
}: {
  initial: SettingsState;
  models: { id: string; name: string; promptPrice: number | null; completionPrice: number | null }[];
  envKey: boolean;
  modelsError: string | null;
  /** The endpoint actually in use (settings, then LLM_BASE_URL, then OpenRouter). */
  effectiveBaseUrl: string;
  openRouter: boolean;
}) {
  const router = useRouter();
  const [settings, setSettings] = useState(initial);
  const [keyDraft, setKeyDraft] = useState("");
  const [baseUrlDraft, setBaseUrlDraft] = useState(initial.baseUrl || effectiveBaseUrl);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const update = <K extends keyof SettingsState>(key: K, value: SettingsState[K]) =>
    setSettings((current) => ({ ...current, [key]: value }));

  const save = async (patch: Partial<SettingsState>) => {
    setBusy("save");
    setError(null);
    setSaved(false);
    try {
      const response = await patchJson<{ settings: SettingsState; keyCleared?: boolean }>("/api/settings", patch);
      setSettings({ ...response.settings, apiKey: response.settings.apiKey });
      setNotice(
        response.keyCleared
          ? "The endpoint moved to another server, so the stored API key was cleared. Add the key for the new endpoint if it needs one."
          : null,
      );
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not save settings");
    } finally {
      setBusy(null);
    }
  };

  const saveKey = async () => {
    if (keyDraft.trim().length < (openRouter ? 10 : 1)) {
      setError(openRouter ? "That does not look like an OpenRouter key" : "Enter a key, or leave it empty if the server needs none");
      return;
    }
    await save({ apiKey: keyDraft.trim() });
    setKeyDraft("");
  };

  const priceLabel = (model: (typeof models)[number]) => {
    if (model.promptPrice === null || model.completionPrice === null) return "Pricing unknown";
    if (!model.promptPrice) return null;
    const perMillion = (value: number) => `$${(value * 1_000_000).toFixed(2)}`;
    return `${perMillion(model.promptPrice)} in / ${perMillion(model.completionPrice)} out per M`;
  };

  const saveEndpoint = (value: string) => {
    const trimmed = value.trim();
    // Saving the OpenRouter URL stores "default", so LLM_BASE_URL or future defaults still apply.
    void save({ baseUrl: trimmed === OPENROUTER_BASE_URL ? "" : trimmed });
  };

  return (
    <div className="space-y-6">
      {error ? (
        <div className="rounded-lg border border-danger/30 bg-danger-dim/50 px-4 py-2.5 text-[13px] text-danger">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div className="flex items-start gap-2 rounded-lg border border-warn/25 bg-warn-dim/40 px-4 py-2.5 text-[13px] text-warn">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {notice}
        </div>
      ) : null}
      {saved ? (
        <div className="flex items-center gap-2 rounded-lg border border-accent/25 bg-accent-dim/50 px-4 py-2.5 text-[13px] text-accent">
          <Check className="h-4 w-4" /> Saved
        </div>
      ) : null}

      <Card>
        <CardHeader
          title="Model endpoint"
          description="Any OpenAI-compatible server. OpenRouter is the default; point this at Ollama or LM Studio to keep every request on your machine."
          actions={<Badge tone={openRouter ? "neutral" : "accent"}>{openRouter ? "OpenRouter" : "custom endpoint"}</Badge>}
        />
        <CardBody className="space-y-3">
          <Field
            label="Base URL"
            hint="The part before /chat/completions, e.g. http://localhost:11434/v1. Only http and https; no credentials in the URL. Changing the server clears the stored key."
          >
            <div className="flex gap-2">
              <Input
                value={baseUrlDraft}
                onChange={(event) => setBaseUrlDraft(event.target.value)}
                placeholder={OPENROUTER_BASE_URL}
                className="font-mono text-[12px]"
                maxLength={300}
                autoComplete="off"
                spellCheck={false}
              />
              <Button variant="primary" onClick={() => saveEndpoint(baseUrlDraft)} disabled={busy !== null}>
                {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Save endpoint
              </Button>
            </div>
          </Field>
          <div className="flex flex-wrap gap-2">
            {ENDPOINT_PRESETS.map((preset) => (
              <Button
                key={preset.id}
                size="sm"
                variant="secondary"
                onClick={() => setBaseUrlDraft(preset.baseUrl)}
                disabled={busy !== null}
              >
                {preset.label}
              </Button>
            ))}
          </div>
          <p className="text-[11px] leading-relaxed text-faint">
            In use: <code className="text-muted">{effectiveBaseUrl}</code>.{" "}
            {openRouter
              ? "Requests go to OpenRouter and the upstream provider of the model you pick."
              : "Requests go only to this server. A local server usually needs no key, and reports no prices, so cost shows as unknown."}
          </p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={openRouter ? "OpenRouter" : "Key and models"}
          description={
            openRouter
              ? "One key, three model choices. The key is stored locally in SQLite; the environment variable is used as a fallback."
              : "The key is optional for a local server. Model ids are whatever the server serves, e.g. llama3.1:8b on Ollama."
          }
          actions={<Badge tone={settings.apiKey === "configured" || envKey || !openRouter ? "accent" : "warn"}>
            {settings.apiKey === "configured" ? "key in settings" : envKey ? "key in environment" : openRouter ? "no key" : "no key needed"}
          </Badge>}
        />
        <CardBody className="space-y-4">
          {openRouter ? (
            <Field
              label="App name"
              hint="Sent as X-OpenRouter-Title, so this app is attributed in OpenRouter's analytics and rankings."
            >
              <Input
                value={settings.appName}
                onChange={(event) => update("appName", event.target.value)}
                placeholder="Pennyloom"
                maxLength={60}
              />
            </Field>
          ) : null}

          <Field
            label="API key"
            hint={openRouter ? "Get one at openrouter.ai/keys. Leave blank to keep the current key." : "Optional. Only sent to the endpoint above."}
          >
            <div className="flex gap-2">
              <div className="relative flex-1">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" />
                <Input
                  type="password"
                  value={keyDraft}
                  onChange={(event) => setKeyDraft(event.target.value)}
                  placeholder={settings.apiKey === "configured" ? "•••••••••••••••• (configured)" : openRouter ? "sk-or-v1-…" : "(none)"}
                  className="pl-8"
                  autoComplete="off"
                />
              </div>
              <Button variant="primary" onClick={saveKey} disabled={busy !== null}>
                {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Save key
              </Button>
              {settings.apiKey === "configured" ? (
                <Button
                  variant="ghost"
                  onClick={() => void save({ apiKey: "" })}
                  disabled={busy !== null}
                  title="Clear the stored key"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
          </Field>

          {modelsError ? (
            <div className="flex items-start gap-2 rounded-lg border border-warn/25 bg-warn-dim/40 px-3 py-2 text-[12px] text-warn">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>Model catalogue unavailable: {modelsError}. You can still type a model id by hand.</span>
            </div>
          ) : null}

          <div className="space-y-4">
            {(Object.keys(TASK_LABELS) as ModelTask[]).map((task) => (
              <div key={task} className="rounded-lg border border-line bg-panel2/30 p-3">
                <div className="flex items-baseline justify-between gap-3">
                  <div>
                    <div className="text-[12.5px] font-medium text-ink">{TASK_LABELS[task].title}</div>
                    <div className="text-[11px] text-faint">{TASK_LABELS[task].description}</div>
                  </div>
                  <Badge>{task}</Badge>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <Input
                    list={`models-${task}`}
                    value={settings.models[task]}
                    onChange={(event) =>
                      update("models", { ...settings.models, [task]: event.target.value })
                    }
                    placeholder={openRouter ? "openai/gpt-4o-mini" : "llama3.1:8b"}
                    className="font-mono text-[12px]"
                  />
                  <datalist id={`models-${task}`}>
                    {models.map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.name}
                      </option>
                    ))}
                  </datalist>
                </div>
                <div className="mt-1 flex items-center justify-between text-[10px] text-faint">
                  <span>
                    {models.find((model) => model.id === settings.models[task])
                      ? priceLabel(models.find((model) => model.id === settings.models[task])!) ?? ""
                      : `Not in the catalogue; it will still be sent to ${openRouter ? "OpenRouter" : "the endpoint"}.`}
                  </span>
                  <span>{models.length} models available</span>
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              onClick={() => void save({ models: settings.models, appName: settings.appName })}
              disabled={busy !== null}
            >
              {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              Save model settings
            </Button>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Privacy"
          description="What leaves this machine. Every AI button shows the exact request before it is sent."
          actions={<Badge tone={settings.redactBeforeSending ? "accent" : "neutral"}>{settings.redactBeforeSending ? "redaction on" : "redaction off"}</Badge>}
        />
        <CardBody>
          <label className="flex items-start gap-3 rounded-lg border border-line bg-panel2/30 p-3">
            <input
              type="checkbox"
              checked={settings.redactBeforeSending}
              onChange={(event) => {
                update("redactBeforeSending", event.target.checked);
                void save({ redactBeforeSending: event.target.checked });
              }}
              disabled={busy !== null}
              className="mt-0.5 h-4 w-4 accent-[#6fe3a1]"
            />
            <span>
              <span className="block text-[12.5px] text-ink">Redact IBANs, account numbers and names before sending</span>
              <span className="block text-[11px] leading-relaxed text-faint">
                IBANs, card- and account-number-like digit runs, and the names you entered for accounts, people and the
                household are replaced with placeholders such as [IBAN_1] or [NAME_1]; the model&apos;s answer is restored
                locally. Merchant names stay visible. Transfers to family members become harder for the model to recognise,
                so expect a few more of them in the review queue.
              </span>
            </span>
          </label>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Review behaviour"
          description="Auto-acceptance is off by default: the first time a merchant appears, you decide."
        />
        <CardBody className="space-y-4">
          <label className="flex items-start gap-3 rounded-lg border border-line bg-panel2/30 p-3">
            <input
              type="checkbox"
              checked={settings.autoAccept}
              onChange={(event) => update("autoAccept", event.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#6fe3a1]"
            />
            <span>
              <span className="block text-[12.5px] text-ink">Auto-accept confident AI suggestions</span>
              <span className="block text-[11px] leading-relaxed text-faint">
                Approved when confidence is at least the threshold and you have already approved that merchant under the same category; a merchant seen for the first time always waits for you. Off means every suggestion waits in the queue. Filter Transactions by source “AI” to review them.
              </span>
            </span>
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Auto-accept threshold">
              <Select
                value={String(settings.autoAcceptThreshold)}
                onChange={(event) => update("autoAcceptThreshold", Number(event.target.value))}
              >
                {[0.7, 0.8, 0.85, 0.9, 0.95, 0.99].map((value) => (
                  <option key={value} value={value}>
                    {Math.round(value * 100)}%
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Transactions per review batch" hint="How many rows the queue loads and the AI call covers.">
              <Input
                type="number"
                min={5}
                max={300}
                value={settings.reviewBatchSize}
                onChange={(event) => update("reviewBatchSize", Number(event.target.value))}
              />
            </Field>
          </div>

          <Button
            variant="primary"
            onClick={() =>
              void save({
                autoAccept: settings.autoAccept,
                autoAcceptThreshold: settings.autoAcceptThreshold,
                reviewBatchSize: settings.reviewBatchSize,
              })
            }
            disabled={busy !== null}
          >
            {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            Save review settings
          </Button>
        </CardBody>
      </Card>
    </div>
  );
}
