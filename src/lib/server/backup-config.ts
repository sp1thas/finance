import type Database from "better-sqlite3";
import { z } from "zod";
import { SCHEMA_VERSION } from "@/db/migrate";
import { PublicError } from "@/lib/errors";
import { parserSpecSchema } from "@/lib/parser/spec";
import { ruleMatcherSchema } from "@/lib/rules/engine";

/**
 * A portable JSON copy of what you author by hand: accounts and their
 * parsers, custom categories, rules, household and person context and budget
 * caps. Transactions and statements are not in it; the SQLite snapshot is the
 * full backup.
 *
 * Restoring merges: a row is only added when nothing with the same identity
 * exists, so an import never overwrites or deletes anything already there.
 */

export const CONFIG_FORMAT = "pennyloom-config";
export const CONFIG_VERSION = 1;

/** In restore order: every table only refers to tables before it. */
export const CONFIG_TABLES = [
  "accounts",
  "categories",
  "parsers",
  "rules",
  "person_context",
  "household_context",
  "budgets",
] as const;
export type ConfigTable = (typeof CONFIG_TABLES)[number];

type Row = Record<string, string | number | null>;

const cell = z.union([z.string().max(1_000_000), z.number(), z.null()]);
const rows = z.array(z.record(z.string().max(64), cell)).max(50_000).default([]);

export const configBackupSchema = z.object({
  format: z.literal(CONFIG_FORMAT),
  version: z.literal(CONFIG_VERSION),
  schemaVersion: z.number().int().min(1),
  exportedAt: z.string(),
  tables: z.object(Object.fromEntries(CONFIG_TABLES.map((table) => [table, rows])) as Record<ConfigTable, typeof rows>),
});
export type ConfigBackup = z.infer<typeof configBackupSchema>;

export function exportConfig(sqlite: Database.Database, now: Date = new Date()): ConfigBackup {
  const select = (sql: string) => sqlite.prepare(sql).all() as Row[];
  return {
    format: CONFIG_FORMAT,
    version: CONFIG_VERSION,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    tables: {
      accounts: select("SELECT * FROM accounts ORDER BY id"),
      // Seeded COICOP categories are recreated on every start; only your own leaves travel.
      categories: select("SELECT * FROM categories WHERE is_seed = 0 ORDER BY depth, path"),
      parsers: select("SELECT * FROM parsers ORDER BY account_id, version"),
      rules: select("SELECT * FROM rules ORDER BY id"),
      person_context: select("SELECT * FROM person_context ORDER BY person"),
      household_context: select("SELECT * FROM household_context ORDER BY id"),
      budgets: select("SELECT * FROM budgets ORDER BY category_path"),
    },
  };
}

export type RestoreCounts = Record<ConfigTable, { added: number; skipped: number }>;

function columnsOf(sqlite: Database.Database, table: ConfigTable): Set<string> {
  return new Set((sqlite.pragma(`table_info(${table})`) as { name: string }[]).map((c) => c.name));
}

function isJson(value: unknown, schema: z.ZodType): boolean {
  if (typeof value !== "string") return false;
  try {
    return schema.safeParse(JSON.parse(value)).success;
  } catch {
    return false;
  }
}

/**
 * Merges a config backup into the database in one transaction. Rows whose
 * identity already exists are skipped, never updated. Parsers whose spec and
 * rules whose matcher fail validation are skipped too, and so is anything
 * pointing at an account or category that does not exist.
 */
export function restoreConfig(sqlite: Database.Database, input: unknown): RestoreCounts {
  const parsed = configBackupSchema.safeParse(input);
  if (!parsed.success) {
    throw new PublicError("Not a Pennyloom config backup (expected a pennyloom-config JSON file)", 422);
  }
  const backup = parsed.data;
  if (backup.schemaVersion > SCHEMA_VERSION) {
    throw new PublicError(
      `This config backup was made by a newer Pennyloom (schema ${backup.schemaVersion}; this version supports up to ${SCHEMA_VERSION}). Upgrade Pennyloom first.`,
      422,
    );
  }

  const counts = Object.fromEntries(CONFIG_TABLES.map((t) => [t, { added: 0, skipped: 0 }])) as RestoreCounts;

  /** INSERT OR IGNORE with only the columns this database knows; names never come from the file. */
  const insert = (table: ConfigTable, row: Row): boolean => {
    const known = columnsOf(sqlite, table);
    const keys = Object.keys(row).filter((key) => known.has(key));
    if (keys.length === 0) return false;
    const sql = `INSERT OR IGNORE INTO ${table} (${keys.map((k) => `"${k}"`).join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`;
    return sqlite.prepare(sql).run(...keys.map((key) => row[key])).changes > 0;
  };
  const tally = (table: ConfigTable, added: boolean) => {
    counts[table][added ? "added" : "skipped"] += 1;
  };

  const categoryId = (path: unknown): string | null => {
    if (typeof path !== "string") return null;
    const found = sqlite.prepare("SELECT id FROM categories WHERE path = ?").get(path) as { id: string } | undefined;
    return found?.id ?? null;
  };

  sqlite.transaction(() => {
    // Accounts: an account with the same org, person, type and currency is the same account.
    const accountIds = new Map<string, string>();
    for (const row of backup.tables.accounts) {
      const existing = sqlite
        .prepare("SELECT id FROM accounts WHERE id = ? OR (org = ? AND person = ? AND type = ? AND currency = ?)")
        .get(row.id, row.org, row.person, row.type, row.currency ?? "EUR") as { id: string } | undefined;
      if (existing) {
        accountIds.set(String(row.id), existing.id);
        tally("accounts", false);
        continue;
      }
      const added = insert("accounts", row);
      if (added) accountIds.set(String(row.id), String(row.id));
      tally("accounts", added);
    }

    // Custom categories, parents first; the parent is found by path so ids may differ.
    for (const row of backup.tables.categories) {
      const path = typeof row.path === "string" ? row.path : "";
      const parentPath = path.includes(":") ? path.slice(0, path.lastIndexOf(":")) : null;
      const parentId = parentPath ? categoryId(parentPath) : null;
      if (!path || (parentPath && !parentId) || categoryId(path)) {
        tally("categories", false);
        continue;
      }
      tally("categories", insert("categories", { ...row, parent_id: parentId, is_seed: 0 }));
    }

    for (const row of backup.tables.parsers) {
      const accountId = accountIds.get(String(row.account_id));
      if (!accountId || !isJson(row.spec, parserSpecSchema)) {
        tally("parsers", false);
        continue;
      }
      tally("parsers", insert("parsers", { ...row, account_id: accountId }));
    }

    for (const row of backup.tables.rules) {
      const id = categoryId(row.category_path);
      if (!id || !isJson(row.matcher, ruleMatcherSchema)) {
        tally("rules", false);
        continue;
      }
      tally("rules", insert("rules", { ...row, category_id: id }));
    }

    // Context is user-authored: add what is missing, never overwrite what is there.
    for (const table of ["person_context", "household_context", "budgets"] as const) {
      for (const row of backup.tables[table]) tally(table, insert(table, row));
    }
  })();

  return counts;
}
