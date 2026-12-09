import type { NextConfig } from "next";

/**
 * Sent on every response. Pennyloom is never meant to be framed, so framing is refused outright
 * (clickjacking). The Content-Security-Policy needs a fresh nonce per request, so src/proxy.ts sets
 * it (src/lib/csp.ts), including `frame-ancestors 'none'`.
 */
export const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3", "exceljs", "unzipper"],
  // The Docker build sets this to get a self-contained server (.next/standalone) without the full
  // node_modules. Native installs keep the default output so `npm start` works as before.
  ...(process.env.PENNYLOOM_STANDALONE === "1" ? { output: "standalone" as const } : {}),
  headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
};

export default nextConfig;
