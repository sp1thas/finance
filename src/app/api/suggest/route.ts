import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { rules, transactions } from "@/db/schema";
import { categorizeBatch } from "@/lib/ai/tasks";
import { modelFor, getSettings } from "@/lib/settings";
import { vendorToken } from "@/lib/parser/normalize";
import { firstMatchingRule } from "@/lib/rules/engine";
import { terminalCategories } from "@/lib/server/categories";
import { loadRules } from "@/lib/server/rules";
import { categorizeTransaction } from "@/lib/server/transactions";
import { bad, fail, json, readJson } from "@/lib/server/http";

const bodySchema = z.object({
  ids: z.array(z.string()).max(200).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  model: z.string().optional(),
  guidance: z.string().max(2000).optional(),
});

const CHUNK = 20;

export async function POST(request: Request) {
  try {
    const body = bodySchema.parse(await readJson(request));
    const db = getDb();
    const settings = getSettings();

    let rows;
    if (body.ids && body.ids.length > 0) {
      rows = db.select().from(transactions).where(inArray(transactions.id, body.ids)).all();
    } else {
      rows = db
        .select()
        .from(transactions)
        .where(inArray(transactions.status, ["uncategorized", "suggested"]))
        .limit(body.limit ?? settings.reviewBatchSize)
        .all();
    }

    const candidates = rows.filter((row) => row.status !== "approved");
    if (candidates.length === 0) return bad("Nothing to suggest", 409);

    // Approved rules run first: deterministic, free, and the owner already
    // accepted them. The model only sees what is left.
    const approvedRules = loadRules("approved");
    const ruleHits = new Map<string, number>();
    const remaining: typeof candidates = [];
    let ruleMatched = 0;

    for (const row of candidates) {
      const vendor = row.vendor ?? (vendorToken(row.counterparty || row.description) || null);
      const rule = firstMatchingRule(approvedRules, {
        description: row.description,
        counterparty: row.counterparty,
        vendor,
        accountId: row.accountId,
        amountCents: row.amountCents,
      });

      if (!rule) {
        remaining.push(row);
        continue;
      }

      const outcome = categorizeTransaction({
        transactionId: row.id,
        categoryPath: rule.categoryPath,
        status: "approved",
        source: "rule",
        ruleId: rule.id,
        confidence: 0.99,
        reason: `Matched the rule: ${rule.promptText}`,
      });

      if (outcome.ok) {
        ruleMatched += 1;
        ruleHits.set(rule.id, (ruleHits.get(rule.id) ?? 0) + 1);
      } else {
        remaining.push(row);
      }
    }

    const now = new Date().toISOString();
    for (const [ruleId, hits] of ruleHits) {
      const current = db.select({ hitCount: rules.hitCount }).from(rules).where(eq(rules.id, ruleId)).get();
      db.update(rules)
        .set({ hitCount: (current?.hitCount ?? 0) + hits, lastMatchedAt: now })
        .where(eq(rules.id, ruleId))
        .run();
    }

    const categoryPaths = terminalCategories().map((category) => category.path);
    const knownRules = approvedRules
      .slice(0, 25)
      .map((rule) => ({ prompt: rule.promptText, categoryPath: rule.categoryPath }));

    const byIndex = new Map<number, string>();
    const records = remaining.map((row, index) => {
      byIndex.set(index, row.id);
      return {
        index,
        date: row.postedAt,
        amount: Math.abs(row.amountCents) / 100,
        currency: row.currency,
        description: row.description,
        counterparty: row.counterparty ?? "",
      };
    });

    let model = body.model ?? modelFor("categorize");
    let applied = 0;
    let autoApproved = 0;
    const failures: string[] = [];

    for (let start = 0; start < records.length; start += CHUNK) {
      const slice = records.slice(start, start + CHUNK);
      try {
        const result = await categorizeBatch({
          transactions: slice,
          categoryPaths,
          knownRules,
          guidance: body.guidance,
          model: body.model,
        });
        model = result.model;

        for (const suggestion of result.suggestions) {
          if (!suggestion.valid) continue;
          const transactionId = byIndex.get(suggestion.index);
          if (!transactionId) continue;
          const autoAccept =
            settings.autoAccept && suggestion.confidence >= settings.autoAcceptThreshold;
          const outcome = categorizeTransaction({
            transactionId,
            categoryPath: suggestion.categoryPath,
            status: autoAccept ? "approved" : "suggested",
            source: "ai",
            confidence: suggestion.confidence,
            reason: suggestion.reason,
            model: result.model,
          });
          if (outcome.ok) {
            applied += 1;
            if (autoAccept) autoApproved += 1;
          }
        }
      } catch (error) {
        failures.push(error instanceof Error ? error.message : "Unknown AI error");
      }
    }

    const updated = db
      .select()
      .from(transactions)
      .where(inArray(transactions.id, candidates.map((row) => row.id)))
      .all();

    return json({
      model: records.length > 0 ? model : "rules only",
      ruleMatched,
      applied,
      autoApproved,
      failures,
      transactions: updated.map((row) => ({
        id: row.id,
        categoryPath: row.categoryPath,
        confidence: row.confidence,
        reason: row.reason,
        status: row.status,
        vendor: row.vendor,
      })),
    });
  } catch (error) {
    return fail(error);
  }
}
