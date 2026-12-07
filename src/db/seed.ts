import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { categories } from "./schema";
import * as schema from "./schema";
import { flattenSeed } from "@/lib/taxonomy/tree";
import { DEFAULT_SETTINGS } from "@/lib/config";

type Db = BetterSQLite3Database<typeof schema>;

/** Idempotent seed: taxonomy tree plus default settings. */
export function seedDatabase(db: Db): void {
  const now = new Date().toISOString();
  const rows = flattenSeed().map((row) => ({
    ...row,
    createdAt: now,
  }));

  db.insert(categories)
    .values(rows)
    .onConflictDoNothing({ target: categories.path })
    .run();

  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    db.insert(schema.settings)
      .values({ key, value: JSON.stringify(value), updatedAt: now })
      .onConflictDoNothing({ target: schema.settings.key })
      .run();
  }
}
