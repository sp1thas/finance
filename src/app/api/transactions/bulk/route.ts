import { inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { transactions } from "@/db/schema";
import { clusterProposal, type RuleProposal } from "@/lib/rules/propose";
import { categorizeTransaction, setTransactionsStatus } from "@/lib/server/transactions";
import { bad, fail, json, readJson } from "@/lib/server/http";

const bodySchema = z.object({
  ids: z.array(z.string()).min(1).max(500),
  action: z.enum(["approve", "reset", "categorize"]),
  categoryPath: z.string().optional(),
  makeRule: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const body = bodySchema.parse(await readJson(request));
    const db = getDb();

    if (body.action === "approve") {
      const count = setTransactionsStatus(body.ids, "approved");
      return json({ updated: count, proposal: null });
    }

    if (body.action === "reset") {
      db.update(transactions)
        .set({
          status: "uncategorized",
          categoryId: null,
          categoryPath: null,
          confidence: null,
          reason: null,
          source: null,
          ruleId: null,
          updatedAt: new Date().toISOString(),
        })
        .where(inArray(transactions.id, body.ids))
        .run();
      return json({ updated: body.ids.length, proposal: null });
    }

    if (!body.categoryPath) return bad("categoryPath is required when categorizing");

    let updated = 0;
    for (const id of body.ids) {
      const result = categorizeTransaction({
        transactionId: id,
        categoryPath: body.categoryPath,
        status: "approved",
        source: "manual",
      });
      if (result.ok) updated += 1;
    }

    let proposal: RuleProposal | null = null;
    if (body.makeRule !== false && updated > 0) {
      const rows = db
        .select({ description: transactions.description, vendor: transactions.vendor })
        .from(transactions)
        .where(inArray(transactions.id, body.ids))
        .all();
      const matcher = clusterProposal({
        descriptions: rows.map((row) => row.description),
        categoryPath: body.categoryPath,
        categoryLabel: body.categoryPath.split(":").slice(1).join(" › "),
      });
      proposal = {
        promptText: `Anything from ${rows[0]?.vendor ?? "this merchant"} goes to ${body.categoryPath
          .split(":")
          .slice(1)
          .join(" › ")}.`,
        matcher,
        rationale: `Covers all ${updated} transactions in this merchant cluster.`,
        source: "local",
      };
    }

    return json({ updated, proposal });
  } catch (error) {
    return fail(error);
  }
}
