import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { settings } from "@/db/schema";
import { DEFAULT_MODELS, DEFAULT_SETTINGS, type ModelTask, type Settings } from "./config";

function readAll(): Record<string, unknown> {
  const db = getDb();
  const rows = db.select().from(settings).all();
  const values: Record<string, unknown> = {};
  for (const row of rows) {
    try {
      values[row.key] = JSON.parse(row.value);
    } catch {
      values[row.key] = row.value;
    }
  }
  return values;
}

export function getSettings(): Settings {
  const values = readAll();
  const models = { ...DEFAULT_MODELS, ...((values.models as Partial<Record<ModelTask, string>>) ?? {}) };
  return {
    models,
    apiKey: typeof values.apiKey === "string" ? values.apiKey : DEFAULT_SETTINGS.apiKey,
    appName:
      typeof values.appName === "string" && values.appName.trim()
        ? values.appName
        : DEFAULT_SETTINGS.appName,
    autoAccept: Boolean(values.autoAccept ?? DEFAULT_SETTINGS.autoAccept),
    autoAcceptThreshold:
      typeof values.autoAcceptThreshold === "number"
        ? values.autoAcceptThreshold
        : DEFAULT_SETTINGS.autoAcceptThreshold,
    reviewBatchSize:
      typeof values.reviewBatchSize === "number"
        ? values.reviewBatchSize
        : DEFAULT_SETTINGS.reviewBatchSize,
  };
}

export function saveSettings(patch: Partial<Settings>): Settings {
  const db = getDb();
  const now = new Date().toISOString();
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const existing = db.select().from(settings).where(eq(settings.key, key)).get();
    if (existing) {
      db.update(settings).set({ value: JSON.stringify(value), updatedAt: now }).where(eq(settings.key, key)).run();
    } else {
      db.insert(settings).values({ key, value: JSON.stringify(value), updatedAt: now }).run();
    }
  }
  return getSettings();
}

/** Settings win; the environment is the fallback so keys stay out of the DB. */
export function resolveApiKey(): string {
  return getSettings().apiKey || process.env.OPENROUTER_API_KEY || "";
}

export function modelFor(task: ModelTask): string {
  return getSettings().models[task] ?? DEFAULT_MODELS[task];
}

const MCP_TOKEN_KEY = "mcpToken";

/** Bearer token for the MCP endpoint, generated on first use. */
export function getMcpToken(): string {
  const db = getDb();
  const row = db.select().from(settings).where(eq(settings.key, MCP_TOKEN_KEY)).get();
  if (row) {
    try {
      const value = JSON.parse(row.value);
      if (typeof value === "string" && value) return value;
    } catch {
      if (row.value) return row.value;
    }
  }
  return rotateMcpToken();
}

export function rotateMcpToken(): string {
  const db = getDb();
  const token = randomUUID();
  const now = new Date().toISOString();
  const existing = db.select().from(settings).where(eq(settings.key, MCP_TOKEN_KEY)).get();
  if (existing) {
    db.update(settings)
      .set({ value: JSON.stringify(token), updatedAt: now })
      .where(eq(settings.key, MCP_TOKEN_KEY))
      .run();
  } else {
    db.insert(settings).values({ key: MCP_TOKEN_KEY, value: JSON.stringify(token), updatedAt: now }).run();
  }
  return token;
}
