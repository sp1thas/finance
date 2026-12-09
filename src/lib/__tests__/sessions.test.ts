import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useTempHome } from "./helpers";

/** Server-side sessions (#116). Synthetic user agents only. */
let sessions: typeof import("@/lib/auth/sessions");
let session: typeof import("@/lib/auth/session");
let store: typeof import("@/lib/auth/store");

beforeAll(async () => {
  useTempHome("sessions");
  sessions = await import("@/lib/auth/sessions");
  session = await import("@/lib/auth/session");
  store = await import("@/lib/auth/store");
});

beforeEach(() => sessions.revokeAllSessions());

describe("summariseUserAgent", () => {
  it.each([
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0", "Edge on Windows"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15", "Safari on macOS"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1", "Chrome on iOS"],
    ["Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36", "Chrome on Android"],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", "Firefox on Linux"],
    ["Mozilla/5.0 (X11; CrOS x86_64 16000.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 OPR/120.0", "Opera on ChromeOS"],
    ["curl/8.10.0", "curl"],
    ["something else entirely", "Other"],
  ])("%s -> %s", (header, expected) => {
    expect(sessions.summariseUserAgent(header)).toBe(expected);
  });

  it("is empty without a header", () => {
    expect(sessions.summariseUserAgent(null)).toBeNull();
    expect(sessions.summariseUserAgent("")).toBeNull();
  });
});

describe("session lifecycle", () => {
  const now = Date.parse("2026-06-01T12:00:00.000Z");

  it("validates a new session and refuses it once revoked", () => {
    const token = sessions.createSession("curl/8.10.0", now);
    expect(sessions.validateSession(token, now + 1000)).toBe(
      sessions.hashSessionId(session.readSessionToken(store.sessionSecret(), token, now)!.sid),
    );
    sessions.revokeSession(token, now + 1500);
    expect(sessions.validateSession(token, now + 2000)).toBeNull();
  });

  it("refuses a session past its expiry and prunes expired rows when a new one starts", () => {
    const old = sessions.createSession(null, now);
    const later = now + (session.SESSION_TTL_SECONDS + 60) * 1000;
    expect(sessions.validateSession(old, later)).toBeNull();
    sessions.createSession(null, later);
    expect(sessions.listSessions(null, later)).toHaveLength(1);
  });

  it("updates last seen at most every five minutes", () => {
    const token = sessions.createSession(null, now);
    sessions.validateSession(token, now + 60_000);
    expect(sessions.listSessions(token, now + 60_000)[0].lastSeenAt).toBe(new Date(now).toISOString());
    sessions.validateSession(token, now + 6 * 60_000);
    expect(sessions.listSessions(token, now + 6 * 60_000)[0].lastSeenAt).toBe(new Date(now + 6 * 60_000).toISOString());
  });

  it("lists live sessions, most recent first, marking the caller's and hiding the full hash", () => {
    const first = sessions.createSession("curl/8.10.0", now);
    const second = sessions.createSession(null, now + 60_000);
    const rows = sessions.listSessions(first, now + 120_000);
    expect(rows.map((row) => row.current)).toEqual([false, true]);
    expect(rows[1].userAgent).toBe("curl");
    expect(rows.every((row) => row.id.length === 12)).toBe(true);
    expect(sessions.listSessions(second, now + 120_000).map((row) => row.current)).toEqual([true, false]);
  });

  it("revokeSession ignores forged values", () => {
    sessions.createSession(null, now);
    sessions.revokeSession("v2.forged.value");
    sessions.revokeSession(null);
    expect(sessions.listSessions(null, now)).toHaveLength(1);
  });
});
