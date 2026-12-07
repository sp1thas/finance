/**
 * Slows down password guessing. One process-wide counter (not per client address):
 * behind a proxy every client shares an address, and headers can be spoofed.
 */
type State = { failures: number; blockedUntil: number };
type GlobalCache = typeof globalThis & { __pennyloomLoginThrottle?: State };

const FREE_ATTEMPTS = 5;
const MAX_DELAY_SECONDS = 15 * 60;

function state(): State {
  const cache = globalThis as GlobalCache;
  return (cache.__pennyloomLoginThrottle ??= { failures: 0, blockedUntil: 0 });
}

/** Seconds to wait before another attempt is allowed (0 when allowed now). */
export function retryAfterSeconds(now = Date.now()): number {
  return Math.max(0, Math.ceil((state().blockedUntil - now) / 1000));
}

export function recordFailure(now = Date.now()): void {
  const s = state();
  s.failures += 1;
  if (s.failures >= FREE_ATTEMPTS) {
    const delay = Math.min(MAX_DELAY_SECONDS, 2 ** (s.failures - FREE_ATTEMPTS + 2));
    s.blockedUntil = now + delay * 1000;
  }
}

export function recordSuccess(): void {
  const s = state();
  s.failures = 0;
  s.blockedUntil = 0;
}
