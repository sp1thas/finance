import { z } from "zod";
import { getDb } from "@/db";
import { categories } from "@/db/schema";
import { categoryIdFromPath, kindForDepth, slug } from "@/lib/taxonomy/tree";
import { categoryByPath } from "@/lib/server/categories";
import { bad, fail, json, readJson } from "@/lib/server/http";

const bodySchema = z.object({
  parentPath: z.string().min(1),
  name: z.string().trim().min(2).max(40),
  code: z.string().trim().max(12).optional(),
});

/** Adding a category is only allowed as a new leaf under an existing class. */
export async function POST(request: Request) {
  try {
    const body = bodySchema.parse(await readJson(request));
    const parent = categoryByPath(body.parentPath);
    if (!parent) return bad("Parent category not found", 404);
    if (parent.depth >= 4) return bad("That node is already a leaf; pick a class above it", 422);

    const segment = slug(body.name);
    if (!segment) return bad("Give the category a usable name", 422);

    const path = `${parent.path}:${segment}`;
    if (categoryByPath(path)) return bad("That category already exists", 409);

    const db = getDb();
    const row = {
      id: categoryIdFromPath(path),
      parentId: parent.id,
      path,
      name: body.name,
      code: body.code ?? null,
      depth: parent.depth + 1,
      kind: kindForDepth(parent.depth + 1),
      isSeed: false,
      sortOrder: 99,
      createdAt: new Date().toISOString(),
    };
    db.insert(categories).values(row).run();
    return json({ category: row }, 201);
  } catch (error) {
    return fail(error);
  }
}
