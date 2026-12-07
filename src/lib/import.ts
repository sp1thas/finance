import { and, count, eq, inArray, isNotNull } from "drizzle-orm";
import { getDb } from "@/db";
import { deletedFingerprints, rules, transactions } from "@/db/schema";import { fingerprint, similarityKey } from "@/lib/dedup";
import { ulid } from "@/lib/ids";
import { vendorToken } from "@/lib/parser/normalize";
import type { Anomaly, ParsedTransaction } from "@/lib/parser/apply";
import { firstMatchingRule, ruleMatcherSchema, type RuleMatcher } from "@/lib/rules/engine";

export type DuplicateSuspect = {
  transactionId: string;
  rowNumber: number;
  postedAt: string;
  amountCents: number;
  description: string;
  existingId: string;
  existingDescription: string;
};

export type ImportReport = {
  statementId: string;
  total: number;
  added: number;
  exactDuplicates: number;
  tombstoned: number;
  suspects: DuplicateSuspect[];
  ruleMatched: number;
  memorySuggested: number;
  anomalies: Anomaly[];
};

type ApprovedRule = {
  id: string;
  matcher: RuleMatcher;
  categoryPath: string;
  categoryId: string | null;
  priority: number;
  status: string;
};

function loadApprovedRules(): ApprovedRule[] {
  const db = getDb();
  const rows = db.select().from(rules).where(eq(rules.status, "approved")).all();
  return rows.flatMap((row) => {
    const parsed = ruleMatcherSchema.safeParse(JSON.parse(row.matcher));
    if (!parsed.success) return [];
    return [
      {
        id: row.id,
        matcher: parsed.data,
        categoryPath: row.categoryPath,
        categoryId: row.categoryId,
        priority: row.priority,
        status: row.status,
      },
    ];
  });
}

type VendorMemory = { path: string; categoryId: string | null; share: number; total: number };

function loadVendorMemory(accountId: string): Map<string, VendorMemory> {
  const db = getDb();
  const rows = db
    .select({
      vendor: transactions.vendor,
      categoryPath: transactions.categoryPath,
      categoryId: transactions.categoryId,
      hits: count(transactions.id),
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.accountId, accountId),
        eq(transactions.status, "approved"),
        isNotNull(transactions.vendor),
        isNotNull(transactions.categoryPath),
      ),
    )
    .groupBy(transactions.vendor, transactions.categoryPath, transactions.categoryId)
    .all();

  const byVendor = new Map<string, VendorMemory>();
  const totals = new Map<string, number>();
  for (const row of rows) {
    if (!row.vendor || !row.categoryPath) continue;
    const key = `${row.vendor}\u0001${row.categoryPath}`;
    const current = byVendor.get(key);
    const hits = Number(row.hits);
    byVendor.set(key, {
      path: row.categoryPath,
      categoryId: row.categoryId,
      share: (current?.share ?? 0) + hits,
      total: hits,
    });
    totals.set(row.vendor, (totals.get(row.vendor) ?? 0) + hits);
  }

  const result = new Map<string, VendorMemory>();
  for (const [key, value] of byVendor) {
    const [vendor] = key.split("\u0001");
    const total = totals.get(vendor) ?? 0;
    const candidate: VendorMemory = {
      ...value,
      share: total > 0 ? value.share / total : 0,
      total,
    };
    const existing = result.get(vendor);
    if (!existing || candidate.share > existing.share) result.set(vendor, candidate);
  }
  return result;
}

/**
 * Insert parsed rows, skipping anything whose fingerprint is already in the
 * ledger. Same-day/amount rows with a different description are inserted but
 * reported as suspects so the owner decides.
 */
export function importParsedRows(input: {
  statementId: string;
  accountId: string;
  currency: string;
  rows: ParsedTransaction[];
  anomalies: Anomaly[];
}): ImportReport {
  const db = getDb();
  const now = new Date().toISOString();
  const approvedRules = loadApprovedRules();
  const memory = loadVendorMemory(input.accountId);

  const prepared = input.rows.map((row) => {
    const fp = fingerprint(input.accountId, row.postedAt, row.amountCents, row.description);
    const sim = similarityKey(input.accountId, row.postedAt, row.amountCents);
    return { row, fp, sim };
  });

  const existingFingerprints = new Set<string>();
  const tombstonedFingerprints = new Set<string>();
  const fingerprints = prepared.map((entry) => entry.fp);
  if (fingerprints.length > 0) {
    const rows = db
      .select({ fingerprint: transactions.fingerprint })
      .from(transactions)
      .where(and(eq(transactions.accountId, input.accountId), inArray(transactions.fingerprint, fingerprints)))
      .all();
    rows.forEach((row) => existingFingerprints.add(row.fingerprint));

    const tombstones = db
      .select({ fingerprint: deletedFingerprints.fingerprint })
      .from(deletedFingerprints)
      .where(
        and(
          eq(deletedFingerprints.accountId, input.accountId),
          inArray(deletedFingerprints.fingerprint, fingerprints),
        ),
      )
      .all();
    tombstones.forEach((row) => tombstonedFingerprints.add(row.fingerprint));
  }

  const existingBySimilarity = new Map<string, { id: string; description: string }>();
  const similarityKeys = [...new Set(prepared.map((entry) => entry.sim))];
  if (similarityKeys.length > 0) {
    const rows = db
      .select({
        id: transactions.id,
        description: transactions.description,
        similarityKey: transactions.similarityKey,
      })
      .from(transactions)
      .where(
        and(eq(transactions.accountId, input.accountId), inArray(transactions.similarityKey, similarityKeys)),
      )
      .all();
    rows.forEach((row) => {
      if (!existingBySimilarity.has(row.similarityKey)) {
        existingBySimilarity.set(row.similarityKey, { id: row.id, description: row.description });
      }
    });
  }

  const report: ImportReport = {
    statementId: input.statementId,
    total: prepared.length,
    added: 0,
    exactDuplicates: 0,
    tombstoned: 0,
    suspects: [],
    ruleMatched: 0,
    memorySuggested: 0,
    anomalies: input.anomalies,
  };

  const ruleHits = new Map<string, number>();
  db.transaction((tx) => {
    for (const { row, fp, sim } of prepared) {
      if (tombstonedFingerprints.has(fp)) {
        report.tombstoned += 1;
        continue;
      }
      if (existingFingerprints.has(fp)) {
        report.exactDuplicates += 1;
        continue;
      }

      const vendor = vendorToken(row.counterparty || row.description) || null;
      const rule = firstMatchingRule(approvedRules, {
        description: row.description,
        counterparty: row.counterparty,
        vendor,
        accountId: input.accountId,
        amountCents: row.amountCents,
      });

      let categoryPath: string | null = null;
      let categoryId: string | null = null;
      let status = "uncategorized";
      let source: string | null = null;
      let confidence: number | null = null;
      let reason: string | null = null;
      let ruleId: string | null = null;

      if (rule) {
        categoryPath = rule.categoryPath;
        categoryId = rule.categoryId;
        status = "approved";
        source = "rule";
        confidence = 0.99;
        reason = "Matched an approved rule";
        ruleId = rule.id;
        report.ruleMatched += 1;
        ruleHits.set(rule.id, (ruleHits.get(rule.id) ?? 0) + 1);
      } else if (vendor && memory.has(vendor)) {
        const candidate = memory.get(vendor)!;
        if (candidate.total >= 3 && candidate.share >= 0.8) {
          categoryPath = candidate.path;
          categoryId = candidate.categoryId;
          status = "suggested";
          source = "memory";
          confidence = Math.min(0.95, 0.7 + candidate.share * 0.25);
          reason = `${candidate.total} earlier ${vendor} transactions were categorised this way`;
          report.memorySuggested += 1;
        }
      }

      const id = ulid();
      tx.insert(transactions)
        .values({
          id,
          accountId: input.accountId,
          statementId: input.statementId,
          sourceRow: row.rowNumber,
          fingerprint: fp,
          similarityKey: sim,
          postedAt: row.postedAt,
          valueDate: row.valueDate,
          amountCents: row.amountCents,
          currency: row.currency || input.currency,
          description: row.description,
          counterparty: row.counterparty,
          vendor,
          balanceCents: row.balanceCents,
          categoryId,
          categoryPath,
          confidence,
          reason,
          source,
          ruleId,
          status,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      const prior = existingBySimilarity.get(sim);
      if (prior) {
        report.suspects.push({
          transactionId: id,
          rowNumber: row.rowNumber,
          postedAt: row.postedAt,
          amountCents: row.amountCents,
          description: row.description,
          existingId: prior.id,
          existingDescription: prior.description,
        });
      }
      existingFingerprints.add(fp);
      report.added += 1;
    }
  });

  for (const [ruleId, hits] of ruleHits) {
    const current = db.select({ hitCount: rules.hitCount }).from(rules).where(eq(rules.id, ruleId)).get();
    db.update(rules)
      .set({ hitCount: (current?.hitCount ?? 0) + hits, lastMatchedAt: now })
      .where(eq(rules.id, ruleId))
      .run();
  }

  return report;
}
