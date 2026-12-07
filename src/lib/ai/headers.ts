/**
 * OpenRouter app attribution.
 *
 * `HTTP-Referer` is the primary identifier (required for an app page) and
 * `X-OpenRouter-Title` is the display name; `X-Title` is kept for older
 * clients. A localhost referer only gets tracked when a title is sent too.
 */
export const DEFAULT_APP_NAME = "Ledgerlens";
export const DEFAULT_APP_URL = "http://localhost:3000";

export function openRouterHeaders(input: {
  apiKey: string;
  appName?: string | null;
  appUrl?: string | null;
}): Record<string, string> {
  const appName = input.appName?.trim() || DEFAULT_APP_NAME;
  const appUrl =
    input.appUrl?.trim() || process.env.OPENROUTER_APP_URL?.trim() || DEFAULT_APP_URL;

  return {
    Authorization: `Bearer ${input.apiKey}`,
    "Content-Type": "application/json",
    "HTTP-Referer": appUrl,
    "X-OpenRouter-Title": appName,
    "X-Title": appName,
  };
}
