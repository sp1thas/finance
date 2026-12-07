const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * Crockford base32 ULID. Time-sortable, 26 chars, collision-safe enough for a
 * local ledger and stable across exports and re-imports.
 */
export function ulid(now: number = Date.now()): string {
  let time = "";
  let value = Math.floor(now);
  for (let i = 0; i < 10; i += 1) {
    time = ALPHABET[value % 32] + time;
    value = Math.floor(value / 32);
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  let random = "";
  for (let i = 0; i < 16; i += 1) {
    random += ALPHABET[bytes[i] % 32];
  }
  return time + random;
}
