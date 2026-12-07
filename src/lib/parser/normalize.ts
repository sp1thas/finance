const PAYMENT_NOISE = [
  /πλ\.?\s*καρτας/gi,
  /πληρωμη\s*με\s*καρτα/gi,
  /αγορα\s*με\s*καρτα/gi,
  /card\s*(payment|purchase|transaction)/gi,
  /pos\s*(purchase|payment)?/gi,
  /contactless/gi,
  /online\s*payment/gi,
];

const TRAILING_NOISE =
  /\s*(ref|reference|αριθ\.?|αρ\.?|κωδ\.?|κωδικος|transaction\s*id|txn)[:\s#]*[a-z0-9-]{3,}\s*$/gi;

export function normalizeWhitespace(value: string): string {
  return value.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

/** Human-readable description, whitespace-collapsed but otherwise untouched. */
export function normalizeDescription(raw: string): string {
  return normalizeWhitespace(String(raw ?? ""));
}

/**
 * Counterparty as it should appear in reports: payment-processor noise, card
 * masks, reference numbers and dates removed. The bank's own wording is kept.
 */
export function deriveCounterparty(raw: string): string {
  let text = normalizeWhitespace(String(raw ?? ""));
  if (!text) return "";

  for (const pattern of PAYMENT_NOISE) text = text.replace(pattern, " ");
  text = text.replace(TRAILING_NOISE, " ");
  text = text.replace(/\b\d{2}[/.-]\d{2}[/.-]\d{2,4}\b/g, " ");
  text = text.replace(/[*#]+\d{2,}/g, " ");
  text = text.replace(/\b\d{6,}\b/g, " ");
  text = text.replace(/[|;]+/g, " ");
  text = normalizeWhitespace(text);
  text = text.replace(/^[-–—:,.]+|[-–—:,.]+$/g, "").trim();

  if (text.length > 48) text = text.slice(0, 48).trim();
  return text || normalizeWhitespace(raw).slice(0, 48);
}

/**
 * A short, stable vendor token used to cluster transactions. "AB VASILOPOULOS
 * ΑΘΗΝΑ" and "AB VASILOPOULOS ΠΕΙΡΑΙΑΣ" share the first two tokens.
 */
export function vendorToken(raw: string): string {
  const text = deriveCounterparty(raw)
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-ZΑ-Ω0-9 ]+/g, " ")
    .replace(/\b(ΑΘΗΝΑ|ATHENS|ΠΕΙΡΑΙΑΣ|PIRAEUS|ΘΕΣΣΑΛΟΝΙΚΗ|GREECE|ΕΛΛΑΔΑ|GR)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const words = text.split(" ").filter((word) => word.length > 1);
  if (words.length === 0) return "";
  return words.slice(0, 2).join(" ").slice(0, 28);
}

export function similarVendor(a: string, b: string): boolean {
  const tokenA = vendorToken(a);
  const tokenB = vendorToken(b);
  if (!tokenA || !tokenB) return false;
  if (tokenA === tokenB) return true;
  const shorter = tokenA.length < tokenB.length ? tokenA : tokenB;
  const longer = shorter === tokenA ? tokenB : tokenA;
  return shorter.length >= 4 && longer.startsWith(shorter);
}
