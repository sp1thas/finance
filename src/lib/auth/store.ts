import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { sessions, settings } from "@/db/schema";
import { hashPassword, validatePassword } from "./password";

const HASH_KEY = "authPasswordHash";
const SECRET_KEY = "authSessionSecret";

function read(key: string): string | null {
  const row = getDb().select().from(settings).where(eq(settings.key, key)).get();
  if (!row) return null;
  try {
    const value = JSON.parse(row.value);
    return typeof value === "string" && value ? value : null;
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = db.select().from(settings).where(eq(settings.key, key)).get();
  if (existing) {
    db.update(settings).set({ value: JSON.stringify(value), updatedAt: now }).where(eq(settings.key, key)).run();
  } else {
    db.insert(settings).values({ key, value: JSON.stringify(value), updatedAt: now }).run();
  }
}

export function passwordHash(): string | null {
  return read(HASH_KEY);
}

export function isConfigured(): boolean {
  return passwordHash() !== null;
}

/** Secret that signs session cookies; created on first use. Replacing it signs everyone out. */
export function sessionSecret(): string {
  const existing = read(SECRET_KEY);
  if (existing) return existing;
  const secret = randomBytes(32).toString("base64url");
  write(SECRET_KEY, secret);
  return secret;
}

/**
 * Sets the password, rotates the session secret and deletes every server-side session, so
 * every earlier token is refused twice over. Returns false (and changes nothing) when a
 * password already exists and `onlyIfUnset` is true.
 */
export async function setPassword(password: string, onlyIfUnset = false): Promise<boolean> {
  const hash = await hashPassword(password);
  if (onlyIfUnset && isConfigured()) return false; // re-check after the async hash
  write(HASH_KEY, hash);
  write(SECRET_KEY, randomBytes(32).toString("base64url"));
  getDb().delete(sessions).run();
  return true;
}

/** Headless installs: PENNYLOOM_PASSWORD seeds the password when none is set yet. */
export async function seedPasswordFromEnv(): Promise<void> {
  const fromEnv = process.env.PENNYLOOM_PASSWORD;
  if (!fromEnv || isConfigured()) return;
  const problem = validatePassword(fromEnv);
  if (problem) {
    console.warn(`PENNYLOOM_PASSWORD ignored: ${problem}`);
    return;
  }
  await setPassword(fromEnv, true);
}
