import type { Metadata } from "next";
import { count } from "drizzle-orm";
import { getDb } from "@/db";
import { transactions } from "@/db/schema";
import { CategoryManager } from "./manager";
import { PageHeader } from "@/components/ui/primitives";
import { buildTree, flattenSeed, type CategoryNode } from "@/lib/taxonomy/tree";
import { loadCategories } from "@/lib/server/categories";
import { getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("categories");
  return { title: t("metaTitle") };
}

export default async function CategoriesPage() {
  const t = await getT("categories");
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
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
      />
      <CategoryManager tree={tree as CategoryNode[]} counts={counts} />
    </>
  );
}
