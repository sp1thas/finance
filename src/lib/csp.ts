/**
 * Content-Security-Policy (#117), built per request in src/proxy.ts with a fresh nonce.
 *
 * - Scripts: only those carrying this request's nonce, and what they load (`'strict-dynamic'`).
 *   Next.js reads the nonce from the request's CSP header and puts it on its own scripts and
 *   inline styles, so every page must render dynamically (the root layout reads `headers()`).
 * - Style elements: `'self'` (the compiled Tailwind file) and this request's nonce.
 * - Style attributes (`style="…"`): allowed through `style-src-attr`. React renders widths and
 *   colours this way and Recharts positions its SVG with them; an attribute cannot run script.
 * - The browser only ever talks to this origin (`connect-src 'self'`): model calls happen on the
 *   server.
 * - No framing, no plugins, no `<base>` hijacking, forms post only here.
 *
 * In development React needs `eval` for its error overlays and Next injects styles without a
 * nonce, so `next dev` gets `'unsafe-eval'` and inline styles. `next start` never does.
 */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Buffer.from(bytes).toString("base64");
}

export function contentSecurityPolicy(nonce: string, dev = process.env.NODE_ENV === "development"): string {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' ${dev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  return directives.join("; ");
}
