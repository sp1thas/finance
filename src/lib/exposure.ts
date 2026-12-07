/**
 * Whether a request's Host header names this machine only (loopback).
 * A non-loopback Host means the app is being reached over a network, where plain HTTP
 * would expose the password and ledger; the UI warns about it.
 */
export function isLoopbackHost(hostHeader: string | null | undefined): boolean {
  if (!hostHeader) return true;
  let host = hostHeader.trim().toLowerCase();
  if (host.startsWith("[")) {
    host = host.slice(1, host.indexOf("]"));
  } else if (host.split(":").length === 2) {
    host = host.split(":")[0];
  }
  if (host === "localhost" || host.endsWith(".localhost") || host === "::1") return true;
  return /^127(\.\d{1,3}){3}$/.test(host);
}
