import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { rules, transactions } from "@/db/schema";
import { matcherMatches, ruleMatcherSchema } from "@/lib/rules/engine";
import { categorizeTransaction } from "@/lib/server/transactions";
import { createRule, loadRules } from "@/lib/server/rules";
import { bad, fail, json, readJson } from "@/lib/server/http";

const bodySchema = z.object({
  promptText: z.string().min(3).max(2000),
  matcher: ruleMatcherSchema,
  categoryPath: z.string().min(3),
  status: z.enum(["proposed", "approved", "disabled"]).default("proposed"),
  provenance: z.string().default("user"),
  sourceTransactionId: z.string().nullish(),
  priority: z.number().int().min(0).max(1000).optional(),
  applyToExisting: z.boolean().default(false),
});

export async function GET() {
  try {
    return json({ rules: loadRules() });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = bodySchema.parse(await readJson(request));
    const rule = createRule({
      promptText: body.promptText,
      matcher: body.matcher,
      categoryPath: body.categoryPath,
      status: body.status,
      provenance: body.provenance,
      sourceTransactionId: body.sourceTransactionId ?? null,
      priority: body.priority,
    });
    if (!rule) return bad("The rule is invalid, or its category does not exist", 422);

    let applied = 0;
    if (body.applyToExisting) {
      const rows = getDb().select().from(transactions).all();
      for (const row of rows) {
        if (row.transferId) continue;
        if (row.status === "approved" && row.categoryPath === rule.categoryPath) continue;
        const matches = matcherMatches(rule.matcher, {
          description: row.description,
          counterparty: row.counterparty,
          vendor: row.vendor,
          accountId: row.accountId,
          amountCents: row.amountCents,
        });
        if (!matches) continue;
        const outcome = categorizeTransaction({
          transactionId: row.id,
          categoryPath: rule.categoryPath,
          status: "approved",
          source: "rule",
          ruleId: rule.id,
          confidence: 0.99,
          reason: "Matched a newly approved rule",
        });
        if (outcome.ok) applied += 1;
      }

      if (applied > 0) {
        const current = getDb()
          .select({ hitCount: rules.hitCount })
          .from(rules)
          .where(eq(rules.id, rule.id))
          .get();
        getDb()
          .update(rules)
          .set({
            hitCount: (current?.hitCount ?? 0) + applied,
            lastMatchedAt: new Date().toISOString(),
          })
          .where(eq(rules.id, rule.id))
          .run();
      }
    }

    return json({ rule, applied }, 201);
  } catch (error) {
    return fail(error);
  }
}
