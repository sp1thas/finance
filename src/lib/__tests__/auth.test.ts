import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { hashPassword, validatePassword, verifyPassword } from "../auth/password";
import { isSameOrigin } from "../auth/origin";
import { createSessionToken, readSessionToken } from "../auth/session";
import { recordFailure, recordSuccess, retryAfterSeconds } from "../auth/throttle";

describe("password hashing", () => {
  it("verifies the right password and rejects others", async () => {
    const stored = await hashPassword("correct horse battery");
    expect(stored.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("correct horse battery", stored)).toBe(true);
    expect(await verifyPassword("correct horse batterz", stored)).toBe(false);
    expect(await verifyPassword("", stored)).toBe(false);
  });

  it("salts every hash", async () => {
    const a = await hashPassword("correct horse battery");
    const b = await hashPassword("correct horse battery");
    expect(a).not.toBe(b);
  });

  it("rejects malformed stored values instead of throwing", async () => {
    for (const bad of ["", "plain", "scrypt$1$2$3", "scrypt$x$8$1$aa$bb", "bcrypt$1$2$3$4$5"]) {
      expect(await verifyPassword("whatever-password", bad)).toBe(false);
    }
  });

  it("validates length", () => {
    expect(validatePassword("short")).toMatch(/at least 12/);
    expect(validatePassword("x".repeat(300))).toMatch(/at most 256/);
    expect(validatePassword(undefined)).toMatch(/required/);
    expect(validatePassword("long enough password")).toBeNull();
  });
});

describe("session tokens", () => {
  const secret = "test-secret";
  const now = 1_800_000_000_000;
  const sid = "synthetic-session-id";

  it("accepts a fresh token and returns its sid", () => {
    expect(readSessionToken(secret, createSessionToken(secret, sid, now), now + 1000)?.sid).toBe(sid);
  });

  it("rejects an expired token", () => {
    const token = createSessionToken(secret, sid, now, 60);
    expect(readSessionToken(secret, token, now + 59_000)).not.toBeNull();
    expect(readSessionToken(secret, token, now + 61_000)).toBeNull();
  });

  it("rejects a token signed with another secret (for example after a password change)", () => {
    expect(readSessionToken("other-secret", createSessionToken(secret, sid, now), now)).toBeNull();
  });

  it("rejects a tampered payload", () => {
    const [v, , sig] = createSessionToken(secret, sid, now).split(".");
    const forged = Buffer.from(JSON.stringify({ sid: "other", iat: 1, exp: 9_999_999_999 })).toString("base64url");
    expect(readSessionToken(secret, `${v}.${forged}.${sig}`, now)).toBeNull();
  });

  it("rejects a correctly signed payload without a sid", () => {
    const body = Buffer.from(JSON.stringify({ iat: 1, exp: 9_999_999_999 })).toString("base64url");
    const sig = createHmac("sha256", secret).update(`v2.${body}`).digest("base64url");
    expect(readSessionToken(secret, `v2.${body}.${sig}`, now)).toBeNull();
  });

  it("no longer accepts v1 tokens, which had no sid and could not be revoked", () => {
    const body = Buffer.from(JSON.stringify({ iat: 1, exp: 9_999_999_999 })).toString("base64url");
    const sig = createHmac("sha256", secret).update(`v1.${body}`).digest("base64url");
    expect(readSessionToken(secret, `v1.${body}.${sig}`, now)).toBeNull();
  });

  it("rejects garbage", () => {
    for (const bad of [undefined, null, "", "x", "v2.a", "v1.a.b", "v2..", "v2.a.b.c"]) {
      expect(readSessionToken(secret, bad, now)).toBeNull();
    }
    expect(readSessionToken("", createSessionToken("", sid, now), now)).toBeNull();
  });
});

describe("same-origin check", () => {
  const host = "localhost:3000";

  it("lets safe methods through without headers", () => {
    expect(isSameOrigin("GET", { host })).toBe(true);
    expect(isSameOrigin("HEAD", { host })).toBe(true);
  });

  it("accepts a matching Origin or Referer on state-changing requests", () => {
    expect(isSameOrigin("POST", { host, origin: "http://localhost:3000" })).toBe(true);
    expect(isSameOrigin("DELETE", { host, referer: "http://localhost:3000/settings" })).toBe(true);
  });

  it("rejects other origins, missing headers and opaque origins", () => {
    expect(isSameOrigin("POST", { host, origin: "https://evil.example" })).toBe(false);
    expect(isSameOrigin("POST", { host, origin: "http://localhost:3001" })).toBe(false);
    expect(isSameOrigin("POST", { host, origin: "http://localhost:3000.evil.example" })).toBe(false);
    expect(isSameOrigin("PATCH", { host })).toBe(false);
    expect(isSameOrigin("POST", { host, origin: "null" })).toBe(false);
    expect(isSameOrigin("POST", { origin: "http://localhost:3000" })).toBe(false);
    expect(isSameOrigin("PUT", { host, referer: "not a url" })).toBe(false);
  });
});

describe("login throttle", () => {
  beforeEach(() => recordSuccess());

  it("allows a few failures, then backs off exponentially", () => {
    const now = 1_000_000;
    for (let i = 0; i < 4; i++) recordFailure(now);
    expect(retryAfterSeconds(now)).toBe(0);
    recordFailure(now);
    expect(retryAfterSeconds(now)).toBe(4);
    recordFailure(now);
    expect(retryAfterSeconds(now)).toBe(8);
    expect(retryAfterSeconds(now + 8_000)).toBe(0);
  });

  it("caps the delay and resets on success", () => {
    const now = 1_000_000;
    for (let i = 0; i < 40; i++) recordFailure(now);
    expect(retryAfterSeconds(now)).toBe(900);
    recordSuccess();
    expect(retryAfterSeconds(now)).toBe(0);
  });
});
