import { z } from "zod";
import { aiReady, getSettings, resolveBaseUrl, saveSettings } from "@/lib/settings";
import { DEFAULT_MODELS, MODEL_TASKS, type Settings } from "@/lib/config";
import { EndpointError, isOpenRouter, normalizeBaseUrl, sameOrigin } from "@/lib/ai/endpoint";
import { fail, json, readJson } from "@/lib/server/http";

const bodySchema = z.object({
  apiKey: z.string().max(300).optional(),
  /** Empty string resets to the default endpoint. */
  baseUrl: z
    .string()
    .max(300)
    .transform((value, ctx) => {
      if (!value.trim()) return "";
      try {
        return normalizeBaseUrl(value);
      } catch (error) {
        ctx.addIssue({ code: "custom", message: error instanceof EndpointError ? error.message : "Invalid base URL" });
        return z.NEVER;
      }
    })
    .optional(),
  appName: z.string().trim().min(1).max(60).optional(),
  autoAccept: z.boolean().optional(),
  autoAcceptThreshold: z.number().min(0).max(1).optional(),
  reviewBatchSize: z.number().int().min(5).max(300).optional(),
  /** USD per UTC calendar month; null removes the cap. */
  monthlySpendCapUsd: z.number().min(0).max(100_000).nullable().optional(),
  redactBeforeSending: z.boolean().optional(),
  models: z
    .object({
      parser: z.string().min(1),
      categorize: z.string().min(1),
      rule: z.string().min(1),
    })
    .partial()
    .optional(),
});

function publicView(settings: Settings) {
  const baseUrl = resolveBaseUrl(settings);
  return {
    settings: { ...settings, apiKey: settings.apiKey ? "configured" : "" },
    endpoint: { baseUrl, openRouter: isOpenRouter(baseUrl), ready: aiReady(settings) },
  };
}

export async function GET() {
  try {
    return json({
      ...publicView(getSettings()),
      defaults: DEFAULT_MODELS,
      tasks: MODEL_TASKS,
      envKeyPresent: Boolean(process.env.OPENROUTER_API_KEY),
    });
  } catch (error) {
    return fail(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const body = bodySchema.parse(await readJson(request));
    const current = getSettings();
    // A key issued for one provider must never be replayed to another: moving the
    // endpoint to a different origin forgets the stored key unless a new one comes with it.
    const movesOrigin =
      body.baseUrl !== undefined &&
      !sameOrigin(resolveBaseUrl(current), resolveBaseUrl({ ...current, baseUrl: body.baseUrl }));
    const apiKey = body.apiKey !== undefined ? body.apiKey.trim() : movesOrigin ? "" : undefined;
    const next = saveSettings({
      ...(apiKey !== undefined ? { apiKey } : {}),
      ...(body.baseUrl !== undefined ? { baseUrl: body.baseUrl } : {}),
      ...(body.appName !== undefined ? { appName: body.appName.trim() } : {}),
      ...(body.autoAccept !== undefined ? { autoAccept: body.autoAccept } : {}),
      ...(body.autoAcceptThreshold !== undefined
        ? { autoAcceptThreshold: body.autoAcceptThreshold }
        : {}),
      ...(body.reviewBatchSize !== undefined ? { reviewBatchSize: body.reviewBatchSize } : {}),
      ...(body.monthlySpendCapUsd !== undefined ? { monthlySpendCapUsd: body.monthlySpendCapUsd } : {}),
      ...(body.redactBeforeSending !== undefined ? { redactBeforeSending: body.redactBeforeSending } : {}),
      ...(body.models ?{ models: { ...current.models, ...body.models } } : {}),
    });
    return json({ ...publicView(next), keyCleared: movesOrigin && body.apiKey === undefined && Boolean(current.apiKey) });
  } catch (error) {
    return fail(error);
  }
}
