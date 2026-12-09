const BASE = "http://pennyloom.invalid";

/**
 * Where to send the browser after sign-in: only a path on this app. Anything a browser could
 * read as another origin falls back to `/`: `//host`, `/\host` (browsers treat `\` as `/`),
 * and paths hiding a tab, newline or other control character, which browsers strip.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (typeof next !== "string" || !next.startsWith("/")) return "/";
  if (next.startsWith("//") || next.includes("\\") || /[\u0000-\u001f\u007f]/.test(next)) return "/";
  let url: URL;
  try {
    url = new URL(next, BASE);
  } catch {
    return "/";
  }
  if (url.origin !== BASE) return "/";
  return `${url.pathname}${url.search}${url.hash}`;
}
