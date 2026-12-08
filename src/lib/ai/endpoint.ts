/**
 * The OpenAI-compatible endpoint the AI tasks talk to.
 *
 * OpenRouter is the default. Any server that speaks the OpenAI chat completions
 * API (Ollama, LM Studio, llama.cpp, vLLM, a corporate gateway) can replace it
 * by setting a base URL such as `http://localhost:11434/v1`.
 *
 * The base URL is configured by the owner for their own server, so loopback and
 * LAN addresses are allowed on purpose. What is refused: anything that is not
 * plain http(s), credentials embedded in the URL (they would end up in logs and
 * backups), fragments, and absurdly long values.
 */
export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

export const ENDPOINT_PRESETS = [
  { id: "openrouter", label: "OpenRouter", baseUrl: OPENROUTER_BASE_URL },
  { id: "ollama", label: "Ollama (local)", baseUrl: "http://localhost:11434/v1" },
  { id: "lmstudio", label: "LM Studio (local)", baseUrl: "http://localhost:1234/v1" },
] as const;

export class EndpointError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EndpointError";
  }
}

const MAX_LENGTH = 300;

/**
 * Validates and normalises a base URL (trimmed, no trailing slash). Throws an
 * `EndpointError` with a message fit to show the owner.
 */
export function normalizeBaseUrl(input: string): string {
  const raw = input.trim();
  if (!raw) throw new EndpointError("Enter a base URL, for example http://localhost:11434/v1.");
  if (raw.length > MAX_LENGTH) throw new EndpointError(`The base URL is longer than ${MAX_LENGTH} characters.`);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new EndpointError(`"${raw.slice(0, 80)}" is not a valid URL. Use the full form, e.g. http://localhost:11434/v1.`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new EndpointError(`Only http:// and https:// endpoints are supported, not ${url.protocol}//.`);
  }
  if (url.username || url.password) {
    throw new EndpointError("Do not put credentials in the URL. Use the API key field instead.");
  }
  if (!url.hostname) throw new EndpointError("The base URL needs a host name.");
  if (url.hash) throw new EndpointError("The base URL must not contain a #fragment.");
  if (url.search) throw new EndpointError("The base URL must not contain a ?query string.");
  return url.toString().replace(/\/+$/, "");
}

/** Like normalizeBaseUrl, but returns null instead of throwing. */
export function safeBaseUrl(input: string | null | undefined): string | null {
  if (!input) return null;
  try {
    return normalizeBaseUrl(input);
  } catch {
    return null;
  }
}

export function isOpenRouter(baseUrl: string): boolean {
  try {
    return new URL(baseUrl).hostname === "openrouter.ai";
  } catch {
    return false;
  }
}

/** A short, human name for the endpoint, used in error messages. */
export function endpointLabel(baseUrl: string): string {
  if (isOpenRouter(baseUrl)) return "OpenRouter";
  try {
    return new URL(baseUrl).host;
  } catch {
    return baseUrl;
  }
}

/** True when two base URLs point at the same origin (scheme, host and port). */
export function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}
