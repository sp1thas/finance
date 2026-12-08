import { createHash, randomBytes } from "node:crypto";
import { desc, eq, isNull, lt, and } from "drizzle-orm";
import { getDb } from "@/db";
import { mcpAudit, mcpTokens, settings } from "@/db/schema";
import { PublicError } from "@/lib/errors";
import { ulid } from "@/lib/ids";

export const TOKEN_PREFIX = "plmcp_";
export const SCOPE_READ = "read";
const MAX_NAME = 60;
const MAX_TOKENS = 25;
const AUDIT_KEEP = 5000;
const LEGACY_KEY = "mcpToken";

export type McpTokenRecord = {
  id: string;
  name: string;
  prefix: string;
  scope: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

/** Tokens are 256 random bits, so a plain SHA-256 is enough to store them safely. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

const columns = {
  id: mcpTokens.id,
  name: mcpTokens.name,
  prefix: mcpTokens.prefix,
  scope: mcpTokens.scope,
  createdAt: mcpTokens.createdAt,
  lastUsedAt: mcpTokens.lastUsedAt,
  revokedAt: mcpTokens.revokedAt,
};

/**
 * Older versions kept one plaintext token in `settings`. Move it to a hashed, named token
 * (so existing clients keep working) and delete the plaintext.
 */
export function migrateLegacyToken(): void {
  const db = getDb();
  const row = db.select().from(settings).where(eq(settings.key, LEGACY_KEY)).get();
  if (!row) return;
  let value: unknown = row.value;
  try {
    value = JSON.parse(row.value);
  } catch {
    // stored as a bare string
  }
  if (typeof value === "string" && value) {
    db.insert(mcpTokens)
      .values({
        id: ulid(),
        name: "Migrated token",
        tokenHash: hashToken(value),
        prefix: "legacy",
        scope: SCOPE_READ,
        createdAt: new Date().toISOString(),
      })
      .onConflictDoNothing()
      .run();
  }
  db.delete(settings).where(eq(settings.key, LEGACY_KEY)).run();
}

export function createToken(name: string): { token: string; record: McpTokenRecord } {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean) throw new PublicError("Give the token a name");
  if (clean.length > MAX_NAME) throw new PublicError(`Token names are at most ${MAX_NAME} characters`);
  const db = getDb();
  migrateLegacyToken();
  const active = db.select({ id: mcpTokens.id }).from(mcpTokens).where(isNull(mcpTokens.revokedAt)).all();
  if (active.length >= MAX_TOKENS) throw new PublicError(`At most ${MAX_TOKENS} active tokens; revoke one first`);

  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  const record: McpTokenRecord = {
    id: ulid(),
    name: clean,
    prefix: token.slice(0, TOKEN_PREFIX.length + 4),
    scope: SCOPE_READ,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
    revokedAt: null,
  };
  db.insert(mcpTokens).values({ ...record, tokenHash: hashToken(token) }).run();
  return { token, record };
}

export function listTokens(): McpTokenRecord[] {
  migrateLegacyToken();
  return getDb().select(columns).from(mcpTokens).orderBy(desc(mcpTokens.createdAt)).all();
}

export function revokeToken(id: string): boolean {
  const result = getDb()
    .update(mcpTokens)
    .set({ revokedAt: new Date().toISOString() })
    .where(and(eq(mcpTokens.id, id), isNull(mcpTokens.revokedAt)))
    .run();
  return result.changes > 0;
}

/** Look a bearer token up by hash. Revoked tokens fail immediately; use is timestamped. */
export function authenticateToken(token: string): McpTokenRecord | null {
  if (!token || token.length > 200) return null;
  const db = getDb();
  migrateLegacyToken();
  const row = db.select(columns).from(mcpTokens).where(eq(mcpTokens.tokenHash, hashToken(token))).get();
  if (!row || row.revokedAt || row.scope !== SCOPE_READ) return null;
  const now = new Date().toISOString();
  db.update(mcpTokens).set({ lastUsedAt: now }).where(eq(mcpTokens.id, row.id)).run();
  return { ...row, lastUsedAt: now };
}

export type AuditEntry = { id: string; tokenId: string | null; at: string; method: string | null; tool: string | null; status: number };

/** Record one MCP call. Never stores arguments, so no financial data lands in the log. */
export function recordAudit(entry: { tokenId: string | null; method: string | null; tool: string | null; status: number }): void {
  const db = getDb();
  db.insert(mcpAudit).values({ id: ulid(), at: new Date().toISOString(), ...entry }).run();
  if (Math.random() < 0.02) {
    const cutoff = db.select({ at: mcpAudit.at }).from(mcpAudit).orderBy(desc(mcpAudit.at)).limit(1).offset(AUDIT_KEEP).get();
    if (cutoff) db.delete(mcpAudit).where(lt(mcpAudit.at, cutoff.at)).run();
  }
}

export function recentAudit(limit = 10): AuditEntry[] {
  return getDb().select().from(mcpAudit).orderBy(desc(mcpAudit.at)).limit(limit).all();
}

// --- rate limiting ------------------------------------------------------------------------

type GlobalCache = typeof globalThis & { __pennyloomMcpRate?: Map<string, number[]> };

export function rateLimitPerMinute(): number {
  const raw = Number(process.env.PENNYLOOM_MCP_RATE_LIMIT);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 120;
}

/** Sliding one-minute window per token. Returns seconds to wait, or 0 when the call is allowed. */
export function rateLimit(tokenId: string, now = Date.now(), limit = rateLimitPerMinute()): number {
  const cache = globalThis as GlobalCache;
  const windows = (cache.__pennyloomMcpRate ??= new Map());
  const recent = (windows.get(tokenId) ?? []).filter((t: number) => now - t < 60_000);
  if (recent.length >= limit) {
    windows.set(tokenId, recent);
    return Math.max(1, Math.ceil((recent[0] + 60_000 - now) / 1000));
  }
  recent.push(now);
  windows.set(tokenId, recent);
  return 0;
}
