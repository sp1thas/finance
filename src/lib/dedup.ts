import { createHash } from "node:crypto";

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The identity of a transaction as printed by the bank. Two overlapping
 * statements that contain the same row produce the same fingerprint, so the
 * unique index turns the import into a no-op instead of a duplicate.
 */
export function fingerprint(
  accountId: string,
  postedAt: string,
  amountCents: number,
  description: string,
): string {
  return createHash("sha256")
    .update([accountId, postedAt, amountCents, fold(description)].join("\u0001"))
    .digest("hex")
    .slice(0, 32);
}

/** Looser key: same account, same day, same amount. Used to flag suspects. */
export function similarityKey(accountId: string, postedAt: string, amountCents: number): string {
  return createHash("sha256")
    .update([accountId, postedAt, amountCents].join("\u0001"))
    .digest("hex")
    .slice(0, 24);
}

export function fileHash(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

export type DuplicateCandidate = {
  id: string;
  accountId: string;
  postedAt: string;
  amountCents: number;
  description: string;
  categoryPath: string | null;
  status: string;
  createdAt: string;
};

export type DuplicateGroup<T extends DuplicateCandidate> = {
  key: string;
  accountId: string;
  postedAt: string;
  amountCents: number;
  /** The row to keep: a categorised row wins over an approved bare one. */
  keepId: string;
  /** Every row shares the same printed text, not just the same amount. */
  identicalText: boolean;
  rows: T[];
};

function keepScore(row: DuplicateCandidate): number {
  let score = 0;
  // Category first: losing a decision costs more than losing an approval.
  if (row.categoryPath) score += 3;
  if (row.status === "approved") score += 2;
  return score;
}

/**
 * Groups transactions that share account, day and amount. That is the same key
 * the importer uses to flag suspects; here it is applied to the whole ledger,
 * and the user decides which row survives.
 */
export function groupDuplicates<T extends DuplicateCandidate>(rows: T[]): DuplicateGroup<T>[] {
  const buckets = new Map<string, T[]>();
  for (const row of rows) {
    const key = similarityKey(row.accountId, row.postedAt, row.amountCents);
    const bucket = buckets.get(key) ?? [];
    bucket.push(row);
    buckets.set(key, bucket);
  }

  const groups: DuplicateGroup<T>[] = [];
  for (const [key, bucket] of buckets) {
    if (bucket.length < 2) continue;
    const ordered = [...bucket].sort((a, b) => {
      const byScore = keepScore(b) - keepScore(a);
      if (byScore !== 0) return byScore;
      if (a.createdAt !== b.createdAt) return a.createdAt.localeCompare(b.createdAt);
      return a.id.localeCompare(b.id);
    });
    const texts = new Set(bucket.map((row) => row.description.trim().toLowerCase()));
    groups.push({
      key,
      accountId: bucket[0].accountId,
      postedAt: bucket[0].postedAt,
      amountCents: bucket[0].amountCents,
      keepId: ordered[0].id,
      identicalText: texts.size === 1,
      rows: ordered,
    });
  }

  return groups.sort(
    (a, b) => b.rows.length - a.rows.length || a.postedAt.localeCompare(b.postedAt),
  );
}
