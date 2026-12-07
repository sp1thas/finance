import { z } from "zod";
import { getSettings, saveSettings } from "@/lib/settings";
import { DEFAULT_MODELS, MODEL_TASKS } from "@/lib/config";
import { fail, json, readJson } from "@/lib/server/http";

const bodySchema = z.object({
  apiKey: z.string().max(300).optional(),
  appName: z.string().trim().min(1).max(60).optional(),
  autoAccept: z.boolean().optional(),
  autoAcceptThreshold: z.number().min(0).max(1).optional(),
  reviewBatchSize: z.number().int().min(5).max(300).optional(),
  models: z
    .object({
      parser: z.string().min(1),
      categorize: z.string().min(1),
      rule: z.string().min(1),
    })
    .partial()
    .optional(),
});

export async function GET() {
  try {
    const settings = getSettings();
    return json({
      settings: { ...settings, apiKey: settings.apiKey ? "configured" : "" },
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
    const next = saveSettings({
      ...(body.apiKey !== undefined ? { apiKey: body.apiKey.trim() } : {}),
      ...(body.appName !== undefined ? { appName: body.appName.trim() } : {}),
      ...(body.autoAccept !== undefined ? { autoAccept: body.autoAccept } : {}),
      ...(body.autoAcceptThreshold !== undefined
        ? { autoAcceptThreshold: body.autoAcceptThreshold }
        : {}),
      ...(body.reviewBatchSize !== undefined ? { reviewBatchSize: body.reviewBatchSize } : {}),
      ...(body.models ? { models: { ...current.models, ...body.models } } : {}),
    });
    return json({ settings: { ...next, apiKey: next.apiKey ? "configured" : "" } });
  } catch (error) {
    return fail(error);
  }
}
