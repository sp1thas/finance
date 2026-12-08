"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, KeyRound, Loader2, Trash2 } from "lucide-react";
import { Badge, Button, Card, CardBody, CardHeader, Field, Input, Select } from "@/components/ui/primitives";
import { ApiError, patchJson } from "@/lib/client";
import { MODEL_TASKS, type ModelTask } from "@/lib/config";
import { useFormat, useT } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n/translate";
import { ENDPOINT_PRESETS, OPENROUTER_BASE_URL } from "@/lib/ai/endpoint";

const TASK_TITLES: Record<ModelTask, MessageKey<"settings">> = {
  parser: "task.parser",
  categorize: "task.categorize",
  rule: "task.rule",
};

const TASK_DESCRIPTIONS: Record<ModelTask, MessageKey<"settings">> = {
  parser: "task.parser.description",
  categorize: "task.categorize.description",
  rule: "task.rule.description",
};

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
  const t = useT("settings");
  const tc = useT("common");
  const { percent: fmtPercent } = useFormat();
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
          ? t("keyCleared")
          : null,
      );
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t("saveFailed"));
    } finally {
      setBusy(null);
    }
  };

  const saveKey = async () => {
    if (keyDraft.trim().length < (openRouter ? 10 : 1)) {
      setError(openRouter ? t("badOpenRouterKey") : t("enterKey"));
      return;
    }
    await save({ apiKey: keyDraft.trim() });
    setKeyDraft("");
  };

  const priceLabel = (model: (typeof models)[number]) => {
    if (model.promptPrice === null || model.completionPrice === null) return t("pricingUnknown");
    if (!model.promptPrice) return null;
    const perMillion = (value: number) => `$${(value * 1_000_000).toFixed(2)}`;
    return t("pricePerMillion", {
      input: perMillion(model.promptPrice),
      output: perMillion(model.completionPrice),
    });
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
          <Check className="h-4 w-4" /> {tc("saved")}
        </div>
      ) : null}

      <Card>
        <CardHeader
          title={t("endpointTitle")}
          description={t("endpointDescription")}
          actions={<Badge tone={openRouter ? "neutral" : "accent"}>{openRouter ? "OpenRouter" : t("customEndpoint")}</Badge>}
        />
        <CardBody className="space-y-3">
          <Field
            label={t("baseUrl")}
            hint={t("baseUrlHint")}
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
                {t("saveEndpoint")}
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
            {t.rich("inUse", { url: <code className="text-muted">{effectiveBaseUrl}</code> })}{" "}
            {openRouter ? t("requestsOpenRouter") : t("requestsLocal")}
          </p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={openRouter ? "OpenRouter" : t("keyAndModels")}
          description={
            openRouter
              ? t("keyDescriptionOpenRouter")
              : t("keyDescriptionLocal")
          }
          actions={<Badge tone={settings.apiKey === "configured" || envKey || !openRouter ? "accent" : "warn"}>
            {settings.apiKey === "configured"
              ? t("keyInSettings")
              : envKey
                ? t("keyInEnvironment")
                : openRouter
                  ? t("noKey")
                  : t("noKeyNeeded")}
          </Badge>}
        />
        <CardBody className="space-y-4">
          {openRouter ? (
            <Field
              label={t("appName")}
              hint={t("appNameHint")}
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
            label={t("apiKey")}
            hint={openRouter ? t("apiKeyHintOpenRouter") : t("apiKeyHintLocal")}
          >
            <div className="flex gap-2">
              <div className="relative flex-1">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" />
                <Input
                  type="password"
                  value={keyDraft}
                  onChange={(event) => setKeyDraft(event.target.value)}
                  placeholder={settings.apiKey === "configured" ? t("keyConfigured") : openRouter ? "sk-or-v1-…" : t("keyNone")}
                  className="pl-8"
                  autoComplete="off"
                />
              </div>
              <Button variant="primary" onClick={saveKey} disabled={busy !== null}>
                {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {t("saveKey")}
              </Button>
              {settings.apiKey === "configured" ? (
                <Button
                  variant="ghost"
                  onClick={() => void save({ apiKey: "" })}
                  disabled={busy !== null}
                  title={t("clearKey")}
                  aria-label={t("clearKey")}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
          </Field>

          {modelsError ? (
            <div className="flex items-start gap-2 rounded-lg border border-warn/25 bg-warn-dim/40 px-3 py-2 text-[12px] text-warn">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{t("catalogueUnavailable", { error: modelsError })}</span>
            </div>
          ) : null}

          <div className="space-y-4">
            {MODEL_TASKS.map((task) => (
              <div key={task} className="rounded-lg border border-line bg-panel2/30 p-3">
                <div className="flex items-baseline justify-between gap-3">
                  <div>
                    <div className="text-[12.5px] font-medium text-ink">{t(TASK_TITLES[task])}</div>
                    <div className="text-[11px] text-faint">{t(TASK_DESCRIPTIONS[task])}</div>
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
                      : openRouter
                        ? t("notInCatalogueOpenRouter")
                        : t("notInCatalogueEndpoint")}
                  </span>
                  <span>{t("modelsAvailable", { count: models.length })}</span>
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
              {t("saveModels")}
            </Button>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={t("privacyTitle")}
          description={t("privacyDescription")}
          actions={<Badge tone={settings.redactBeforeSending ? "accent" : "neutral"}>{settings.redactBeforeSending ? t("redactionOn") : t("redactionOff")}</Badge>}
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
              className="mt-0.5 h-4 w-4 accent-accent"
            />
            <span>
              <span className="block text-[12.5px] text-ink">{t("redactLabel")}</span>
              <span className="block text-[11px] leading-relaxed text-faint">
                {t("redactHint")}
              </span>
            </span>
          </label>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={t("reviewTitle")}
          description={t("reviewDescription")}
        />
        <CardBody className="space-y-4">
          <label className="flex items-start gap-3 rounded-lg border border-line bg-panel2/30 p-3">
            <input
              type="checkbox"
              checked={settings.autoAccept}
              onChange={(event) => update("autoAccept", event.target.checked)}
              className="mt-0.5 h-4 w-4 accent-accent"
            />
            <span>
              <span className="block text-[12.5px] text-ink">{t("autoAcceptLabel")}</span>
              <span className="block text-[11px] leading-relaxed text-faint">
                {t("autoAcceptHint")}
              </span>
            </span>
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("threshold")}>
              <Select
                value={String(settings.autoAcceptThreshold)}
                onChange={(event) => update("autoAcceptThreshold", Number(event.target.value))}
              >
                {[0.7, 0.8, 0.85, 0.9, 0.95, 0.99].map((value) => (
                  <option key={value} value={value}>
                    {fmtPercent(value)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("batchSize")} hint={t("batchSizeHint")}>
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
            {t("saveReview")}
          </Button>
        </CardBody>
      </Card>
    </div>
  );
}
