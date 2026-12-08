import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts, categories } from "@/db/schema";

export type CategoryRow = typeof categories.$inferSelect;

export function loadCategories(): CategoryRow[] {
  return getDb().select().from(categories).orderBy(categories.path).all();
}

/** Nodes with no children: the only paths a transaction may point at. */
export function terminalCategories(): { id: string; path: string; label: string }[] {
  const all = loadCategories();
  const parents = new Set(all.map((row) => row.parentId).filter(Boolean));
  return all
    .filter((row) => !parents.has(row.id))
    .map((row) => ({
      id: row.id,
      path: row.path,
      label: row.path.split(":").slice(1).join(" › "),
    }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

export function categoryByPath(path: string): CategoryRow | null {
  return getDb().select().from(categories).where(eq(categories.path, path)).get() ?? null;
}

export type AccountRow = typeof accounts.$inferSelect;

export function loadAccounts(): AccountRow[] {
  return getDb().select().from(accounts).orderBy(accounts.org, accounts.person, accounts.type).all();
}

export function accountLabel(account: Pick<AccountRow, "org" | "person" | "type"> & { isDemo?: boolean }): string {
  return `${account.org} · ${account.person} · ${account.type}${account.isDemo ? " (demo)" : ""}`;
}

export function loadAccountMap(): Map<string, AccountRow> {
  return new Map(loadAccounts().map((account) => [account.id, account]));
}
