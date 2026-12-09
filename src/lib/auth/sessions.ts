import { createHash, randomBytes } from "node:crypto";
import { desc, eq, lte } from "drizzle-orm";
import { getDb } from "@/db";
import { sessions } from "@/db/schema";
import { createSessionToken, readSessionToken, SESSION_TTL_SECONDS } from "./session";
import { sessionSecret } from "./store";

/**
 * Server-side sessions (#116). The cookie carries a signed token with a random `sid`; the
 * `sessions` table holds only SHA-256(sid). A token is valid only while its row exists, so
 * signing out, "sign out everywhere" and a password change end it even if it was copied.
 */

/** `last_seen_at` is written at most this often, so most requests stay read-only. */
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export type SessionRow = { id: string; createdAt: string; lastSeenAt: string; userAgent: string | null; current: boolean };

export function hashSessionId(sid: string): string {
  return createHash("sha256").update(sid).digest("hex");
}

/** "Firefox on Linux": enough to recognise a device, without storing the full header. */
export function summariseUserAgent(header: string | null | undefined): string | null {
  if (!header) return null;
  const ua = header.slice(0, 512);
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\/|CriOS\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : /^curl\//.test(ua)
              ? "curl"
              : null;
  const os = /iPhone|iPad|iPod/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X|Macintosh/.test(ua)
          ? "macOS"
          : /CrOS/.test(ua)
            ? "ChromeOS"
            : /Linux/.test(ua)
              ? "Linux"
              : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser ?? os ?? "Other";
}

/** Starts a session: stores the hash of a fresh random id and returns the cookie value. */
export function createSession(userAgent: string | null | undefined, now = Date.now()): string {
  const db = getDb();
  const at = new Date(now).toISOString();
  db.delete(sessions).where(lte(sessions.expiresAt, at)).run();
  const sid = randomBytes(32).toString("base64url");
  db.insert(sessions)
    .values({
      id: hashSessionId(sid),
      createdAt: at,
      lastSeenAt: at,
      expiresAt: new Date(now + SESSION_TTL_SECONDS * 1000).toISOString(),
      userAgent: summariseUserAgent(userAgent),
    })
    .run();
  return createSessionToken(sessionSecret(), sid, now);
}

/** The row id of a live session for this cookie value, or null. One primary-key lookup. */
export function validateSession(token: string | undefined | null, now = Date.now()): string | null {
  const payload = readSessionToken(sessionSecret(), token, now);
  if (!payload) return null;
  const db = getDb();
  const id = hashSessionId(payload.sid);
  const row = db.select().from(sessions).where(eq(sessions.id, id)).get();
  if (!row || Date.parse(row.expiresAt) <= now) return null;
  if (now - Date.parse(row.lastSeenAt) >= TOUCH_INTERVAL_MS) {
    db.update(sessions).set({ lastSeenAt: new Date(now).toISOString() }).where(eq(sessions.id, id)).run();
  }
  return id;
}

/** Ends the session this cookie value belongs to. A forged or expired value changes nothing. */
export function revokeSession(token: string | undefined | null, now = Date.now()): void {
  const payload = readSessionToken(sessionSecret(), token, now);
  if (!payload) return;
  getDb().delete(sessions).where(eq(sessions.id, hashSessionId(payload.sid))).run();
}

/** Ends every session, including the caller's. The password stays as it is. */
export function revokeAllSessions(): void {
  getDb().delete(sessions).run();
}

/** Live sessions, most recently used first, with the caller's own marked. */
export function listSessions(currentToken: string | undefined | null, now = Date.now()): SessionRow[] {
  const payload = readSessionToken(sessionSecret(), currentToken, now);
  const currentId = payload ? hashSessionId(payload.sid) : null;
  const at = new Date(now).toISOString();
  return getDb()
    .select()
    .from(sessions)
    .orderBy(desc(sessions.lastSeenAt))
    .all()
    .filter((row) => row.expiresAt > at)
    .map((row) => ({
      // A display key only; the full hash never leaves the server.
      id: row.id.slice(0, 12),
      createdAt: row.createdAt,
      lastSeenAt: row.lastSeenAt,
      userAgent: row.userAgent,
      current: row.id === currentId,
    }));
}
