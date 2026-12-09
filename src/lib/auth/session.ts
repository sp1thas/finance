import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "pennyloom_session";
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

/** `sid` is the random session id; the server keeps only its hash (src/lib/auth/sessions.ts). */
export type SessionPayload = { sid: string; iat: number; exp: number };

function sign(secret: string, body: string): Buffer {
  return createHmac("sha256", secret).update(body).digest();
}

/**
 * `v2.<payload>.<signature>`. The signature lets the proxy refuse forged or expired tokens
 * without touching the database, and changing the secret signs everyone out. The `sid` must
 * also name a live row in `sessions`, which is what sign-out removes (#116). `v1` tokens (no
 * `sid`, so not revocable) are no longer accepted: upgrading signs everyone out once.
 */
export function createSessionToken(
  secret: string,
  sid: string,
  now = Date.now(),
  ttlSeconds = SESSION_TTL_SECONDS,
): string {
  const payload: SessionPayload = { sid, iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + ttlSeconds };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `v2.${body}.${sign(secret, `v2.${body}`).toString("base64url")}`;
}

/** The payload of a well-formed, correctly signed, unexpired token; otherwise null. */
export function readSessionToken(
  secret: string,
  token: string | undefined | null,
  now = Date.now(),
): SessionPayload | null {
  if (!token || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v2") return null;
  const given = Buffer.from(parts[2], "base64url");
  const expected = sign(secret, `v2.${parts[1]}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString()) as Partial<SessionPayload>;
    if (typeof payload.sid !== "string" || !payload.sid) return null;
    if (typeof payload.exp !== "number" || payload.exp * 1000 <= now) return null;
    return { sid: payload.sid, iat: Number(payload.iat), exp: payload.exp };
  } catch {
    return null;
  }
}
