import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { isConfigured, seedPasswordFromEnv } from "./store";

/**
 * One-time first-run setup code (#115). A fresh install without a password and without
 * PENNYLOOM_PASSWORD prints a random code to the server log; `POST /api/auth/setup` requires it.
 * Reading the log proves the person setting the password operates the server, which the `Host`
 * header (chosen by the client) never could.
 *
 * Only the SHA-256 of the normalised code is kept, in memory: a restart before setup prints a new
 * code, and a successful setup forgets it. Held on `globalThis` because Next.js bundles the
 * instrumentation hook, the proxy and route handlers separately within one process.
 */

/** Crockford base32: no I, L, O or U, so the code survives being read aloud or retyped. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const GROUPS = 7;
const GROUP_LENGTH = 4;
/** 28 symbols of 5 bits each: 140 bits of entropy. */
export const SETUP_CODE_BITS = GROUPS * GROUP_LENGTH * 5;
/** Longer input is refused before hashing; the formatted code is 34 characters. */
const MAX_INPUT_LENGTH = 128;
/** The log line operators and scripts look for (`docker logs … | grep`). */
export const SETUP_CODE_LOG_PREFIX = "Pennyloom first-run setup code:";

type State = { hash: Buffer | null };
type GlobalCache = typeof globalThis & { __pennyloomSetupCode?: State };

function state(): State {
  const cache = globalThis as GlobalCache;
  return (cache.__pennyloomSetupCode ??= { hash: null });
}

function digest(normalised: string): Buffer {
  return createHash("sha256").update(normalised).digest();
}

/** Upper-case, drop spaces and dashes, and read the look-alikes O, I and L as 0, 1 and 1. */
export function normaliseSetupCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[\s-]+/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
}

/** A fresh random code, formatted in dash-separated groups of four. */
export function generateSetupCode(): string {
  // 256 is a multiple of 32, so masking a random byte to 5 bits keeps every symbol equally likely.
  const symbols = Array.from(randomBytes(GROUPS * GROUP_LENGTH), (byte) => ALPHABET[byte & 31]);
  const groups: string[] = [];
  for (let i = 0; i < symbols.length; i += GROUP_LENGTH) groups.push(symbols.slice(i, i + GROUP_LENGTH).join(""));
  return groups.join("-");
}

/** Replaces any earlier code with a new one, prints it once and returns it. */
export function issueSetupCode(log: (line: string) => void = console.log): string {
  const code = generateSetupCode();
  state().hash = digest(normaliseSetupCode(code));
  log(`${SETUP_CODE_LOG_PREFIX} ${code}`);
  log(
    "Open /setup in your browser and enter this code with your new password. It works once; restarting before setup prints a new code.",
  );
  return code;
}

export function hasSetupCode(): boolean {
  return state().hash !== null;
}

/**
 * Issues a code when the install still needs one: no password stored and none seeded from
 * PENNYLOOM_PASSWORD. Idempotent, so the startup hook, the proxy and the setup route can all
 * call it; the code is printed only the first time.
 */
export async function ensureSetupCode(log?: (line: string) => void): Promise<void> {
  await seedPasswordFromEnv();
  if (isConfigured()) {
    clearSetupCode();
    return;
  }
  if (!hasSetupCode()) issueSetupCode(log);
}

/** Constant-time check of a submitted code against the stored hash. */
export function verifySetupCode(input: unknown): boolean {
  const expected = state().hash;
  if (!expected || typeof input !== "string" || input.length > MAX_INPUT_LENGTH) return false;
  return timingSafeEqual(digest(normaliseSetupCode(input)), expected);
}

/** Forgets the code: after a successful setup it must never work again. */
export function clearSetupCode(): void {
  state().hash = null;
}
