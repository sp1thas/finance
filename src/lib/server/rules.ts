import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { rules, transactions } from "@/db/schema";
import { ulid } from "@/lib/ids";
import {
  ruleMatcherSchema,
  type RuleMatcher,
  type RuleTarget,
} from "@/lib/rules/engine";
import { categoryByPath } from "./categories";

export type RuleRecord = {
  id: string;
  promptText: string;
  matcher: RuleMatcher;
  categoryId: string | null;
  categoryPath: string;
  priority: number;
  status: string;
  provenance: string;
  sourceTransactionId: string | null;
  hitCount: number;
  lastMatchedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export function loadRules(status?: string): RuleRecord[] {
  const db = getDb();
  const rows = status
    ? db.select().from(rules).where(eq(rules.status, status)).orderBy(desc(rules.createdAt)).all()
    : db.select().from(rules).orderBy(desc(rules.createdAt)).all();

  return rows.flatMap((row) => {
    const parsed = ruleMatcherSchema.safeParse(JSON.parse(row.matcher));
    if (!parsed.success) return [];
    return [
      {
        id: row.id,
        promptText: row.promptText,
        matcher: parsed.data,
        categoryId: row.categoryId,
        categoryPath: row.categoryPath,
        priority: row.priority,
        status: row.status,
        provenance: row.provenance,
        sourceTransactionId: row.sourceTransactionId,
        hitCount: row.hitCount,
        lastMatchedAt: row.lastMatchedAt,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      },
    ];
  });
}

export function createRule(input: {
  promptText: string;
  matcher: RuleMatcher;
  categoryPath: string;
  status?: string;
  provenance?: string;
  sourceTransactionId?: string | null;
  priority?: number;
}): RuleRecord | null {
  const category = categoryByPath(input.categoryPath);
  if (!category) return null;
  const parsed = ruleMatcherSchema.safeParse(input.matcher);
  if (!parsed.success) return null;

  const db = getDb();
  const now = new Date().toISOString();
  const id = ulid();
  db.insert(rules)
    .values({
      id,
      promptText: input.promptText,
      matcher: JSON.stringify(parsed.data),
      categoryId: category.id,
      categoryPath: category.path,
      priority: input.priority ?? 100,
      status: input.status ?? "proposed",
      provenance: input.provenance ?? "user",
      sourceTransactionId: input.sourceTransactionId ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return loadRules().find((rule) => rule.id === id) ?? null;
}

export function updateRule(
  id: string,
  patch: { status?: string; promptText?: string; matcher?: RuleMatcher; priority?: number; categoryPath?: string },
): RuleRecord | null {
  const db = getDb();
  const existing = db.select().from(rules).where(eq(rules.id, id)).get();
  if (!existing) return null;

  const values: Record<string, unknown> = { updatedAt: new Date().toISOString() };
  if (patch.status) values.status = patch.status;
  if (patch.promptText) values.promptText = patch.promptText;
  if (patch.priority !== undefined) values.priority = patch.priority;
  if (patch.matcher) {
    const parsed = ruleMatcherSchema.safeParse(patch.matcher);
    if (!parsed.success) return null;
    values.matcher = JSON.stringify(parsed.data);
  }
  if (patch.categoryPath) {
    const category = categoryByPath(patch.categoryPath);
    if (!category) return null;
    values.categoryPath = category.path;
    values.categoryId = category.id;
  }

  db.update(rules).set(values).where(eq(rules.id, id)).run();
  return loadRules().find((rule) => rule.id === id) ?? null;
}

export function deleteRule(id: string): boolean {
  const db = getDb();
  const existing = db.select({ id: rules.id }).from(rules).where(eq(rules.id, id)).get();
  if (!existing) return false;
  db.delete(rules).where(eq(rules.id, id)).run();
  return true;
}

/** History the rule tester runs against. */
export function ruleTargets(limit = 1500): (RuleTarget & { date: string })[] {
  return getDb()
    .select({
      id: transactions.id,
      description: transactions.description,
      counterparty: transactions.counterparty,
      vendor: transactions.vendor,
      accountId: transactions.accountId,
      amountCents: transactions.amountCents,
      categoryPath: transactions.categoryPath,
      date: transactions.postedAt,
    })
    .from(transactions)
    .orderBy(desc(transactions.postedAt))
    .limit(limit)
    .all();
}

export function countRules(): { proposed: number; approved: number } {
  const all = getDb().select({ status: rules.status }).from(rules).all();
  return {
    proposed: all.filter((rule) => rule.status === "proposed").length,
    approved: all.filter((rule) => rule.status === "approved").length,
  };
}

export function rulesByIds(ids: string[]): RuleRecord[] {
  return loadRules().filter((rule) => ids.includes(rule.id));
}
