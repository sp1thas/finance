import { count } from "drizzle-orm";
import { getDb } from "@/db";
import { transactions } from "@/db/schema";
import { CategoryManager } from "./manager";
import { PageHeader } from "@/components/ui/primitives";
import { buildTree, flattenSeed, type CategoryNode } from "@/lib/taxonomy/tree";
import { loadCategories } from "@/lib/server/categories";

export const dynamic = "force-dynamic";

export default function CategoriesPage() {
  const rows = loadCategories();
  const tree = buildTree(
    rows.length > 0
      ? rows.map((row) => ({
          id: row.id,
          parentId: row.parentId,
          path: row.path,
          name: row.name,
          code: row.code,
          depth: row.depth,
          kind: row.kind,
          isSeed: row.isSeed,
          sortOrder: row.sortOrder,
        }))
      : flattenSeed(),
  );

  const counts = Object.fromEntries(
    getDb()
      .select({ path: transactions.categoryPath, value: count() })
      .from(transactions)
      .groupBy(transactions.categoryPath)
      .all()
      .filter((row) => row.path)
      .map((row) => [row.path as string, Number(row.value)]),
  );

  return (
    <>
      <PageHeader
        eyebrow="Categories"
        title="One tree, no free text"
        description="Consumption follows COICOP 2018. Transfers, cash, loan principal, taxes and donations sit under Expenses › Excluded and are not treated as consumption."
      />
      <CategoryManager tree={tree as CategoryNode[]} counts={counts} />
    </>
  );
}
