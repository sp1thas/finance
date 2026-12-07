const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function hostOf(value: string): string | null {
  try {
    return new URL(value).host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * CSRF defence for browsers: a state-changing request must come from the same origin
 * as the page it targets. `Origin` is checked first, `Referer` is the fallback; a
 * request with neither is rejected.
 */
export function isSameOrigin(
  method: string,
  headers: { origin?: string | null; referer?: string | null; host?: string | null },
): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return true;
  const host = headers.host?.toLowerCase();
  if (!host) return false;
  const source = headers.origin && headers.origin !== "null" ? headers.origin : headers.referer;
  if (!source) return false;
  return hostOf(source) === host;
}
