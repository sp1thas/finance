import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "pennyloom_session";
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

type Payload = { iat: number; exp: number };

function sign(secret: string, body: string): Buffer {
  return createHmac("sha256", secret).update(body).digest();
}

/** `v1.<payload>.<signature>`: stateless, so changing the secret signs everyone out. */
export function createSessionToken(secret: string, now = Date.now(), ttlSeconds = SESSION_TTL_SECONDS): string {
  const payload: Payload = { iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + ttlSeconds };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `v1.${body}.${sign(secret, `v1.${body}`).toString("base64url")}`;
}

export function verifySessionToken(secret: string, token: string | undefined | null, now = Date.now()): boolean {
  if (!token || !secret) return false;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;
  const given = Buffer.from(parts[2], "base64url");
  const expected = sign(secret, `v1.${parts[1]}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString()) as Payload;
    return typeof payload.exp === "number" && payload.exp * 1000 > now;
  } catch {
    return false;
  }
}
