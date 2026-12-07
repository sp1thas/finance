import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { transactions } from "@/db/schema";
import { vendorToken } from "@/lib/parser/normalize";

export type VendorCluster = {
  vendor: string;
  count: number;
  netCents: number;
  suggestedPath: string | null;
  confidence: number | null;
  sampleDescription: string;
};

/**
 * Merchant clusters over everything still waiting for review. One decision can
 * settle a whole cluster, which is where most of the review time goes.
 */
export function loadUnreviewedClusters(limit = 2000, accountId?: string): VendorCluster[] {
  const openStatuses = inArray(transactions.status, ["uncategorized", "suggested"]);
  const rows = getDb()
    .select({
      vendor: transactions.vendor,
      description: transactions.description,
      categoryPath: transactions.categoryPath,
      confidence: transactions.confidence,
      amountCents: transactions.amountCents,
    })
    .from(transactions)
    .where(accountId ? and(openStatuses, eq(transactions.accountId, accountId)) : openStatuses)
    .limit(limit)
    .all();

  const clusters = new Map<string, VendorCluster & { pathCounts: Map<string, { count: number; confidence: number }> }>();

  for (const row of rows) {
    const vendor = row.vendor || vendorToken(row.description) || row.description.slice(0, 28);
    if (!vendor) continue;
    const key = vendor.toUpperCase();
    const existing =
      clusters.get(key) ??
      ({
        vendor,
        count: 0,
        netCents: 0,
        suggestedPath: null,
        confidence: null,
        sampleDescription: row.description,
        pathCounts: new Map(),
      } as VendorCluster & { pathCounts: Map<string, { count: number; confidence: number }> });

    existing.count += 1;
    existing.netCents += row.amountCents;
    if (row.categoryPath) {
      const current = existing.pathCounts.get(row.categoryPath) ?? { count: 0, confidence: 0 };
      current.count += 1;
      current.confidence = Math.max(current.confidence, row.confidence ?? 0);
      existing.pathCounts.set(row.categoryPath, current);
    }
    clusters.set(key, existing);
  }

  return [...clusters.values()]
    .map((cluster) => {
      const best = [...cluster.pathCounts.entries()].sort((a, b) => b[1].count - a[1].count)[0];
      return {
        vendor: cluster.vendor,
        count: cluster.count,
        netCents: cluster.netCents,
        suggestedPath: best?.[0] ?? null,
        confidence: best?.[1].confidence ?? null,
        sampleDescription: cluster.sampleDescription,
      };
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, 40);
}

export function clusterTransactionIds(vendor: string): string[] {
  const rows = getDb()
    .select({ id: transactions.id, vendor: transactions.vendor, description: transactions.description })
    .from(transactions)
    .where(and(inArray(transactions.status, ["uncategorized", "suggested"])))
    .all();
  const key = vendor.toUpperCase();
  return rows
    .filter((row) => (row.vendor || vendorToken(row.description)).toUpperCase() === key)
    .map((row) => row.id);
}
