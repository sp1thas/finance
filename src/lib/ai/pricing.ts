/**
 * Per-token model prices, remembered from the endpoint's catalogue.
 *
 * `listModels()` fills this cache whenever it runs (Settings, /api/models and
 * every pre-call estimate). chatJson only reads it, so a call never waits on
 * the catalogue. A model that is not in the catalogue, or a catalogue without
 * prices (local servers), has unknown pricing: null, never zero.
 */
export type ModelPricing = { prompt: number; completion: number };

const TTL_MS = 60 * 60 * 1000;

type Entry = { at: number; prices: Map<string, ModelPricing> };
const catalogues = new Map<string, Entry>();

export function rememberCatalogue(
  baseUrl: string,
  models: { id: string; promptPrice: number | null; completionPrice: number | null }[],
  now = Date.now(),
): void {
  const prices = new Map<string, ModelPricing>();
  for (const model of models) {
    if (model.promptPrice === null || model.completionPrice === null) continue;
    prices.set(model.id, { prompt: model.promptPrice, completion: model.completionPrice });
  }
  catalogues.set(baseUrl, { at: now, prices });
}

/** True when the catalogue of this endpoint was fetched within the last hour. */
export function catalogueFresh(baseUrl: string, now = Date.now()): boolean {
  const entry = catalogues.get(baseUrl);
  return Boolean(entry && now - entry.at < TTL_MS);
}

export function cachedPricing(model: string, baseUrl: string): ModelPricing | null {
  return catalogues.get(baseUrl)?.prices.get(model) ?? null;
}

export function forgetCatalogues(): void {
  catalogues.clear();
}

/** Cost of a finished call from its token counts; null when anything is unknown. */
export function costFromUsage(
  pricing: ModelPricing | null,
  promptTokens: number | undefined,
  completionTokens: number | undefined,
): number | null {
  if (!pricing || typeof promptTokens !== "number" || typeof completionTokens !== "number") return null;
  return promptTokens * pricing.prompt + completionTokens * pricing.completion;
}
