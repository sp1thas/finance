/**
 * Optional redaction of what goes to the model, restored locally afterwards.
 *
 * Three kinds of value are replaced by stable placeholders before a request is
 * built: IBANs (`[IBAN_1]`), card- and account-number-like digit runs
 * (`[ACCOUNT_1]`), and the household's own names from the context tables
 * (`[NAME_1]`). The same value always gets the same placeholder within one
 * request, so the model can still see that two rows share a counterparty. The
 * mapping never leaves the machine; placeholders in the model's answer are put
 * back before anything is stored or shown.
 *
 * Detection is deliberately pattern-based and errs towards redacting:
 * - IBAN: two letters, two check digits, then 4-character groups (spaced,
 *   dashed or compact), with at least eight digits after the country code.
 * - Account/card: nine or more digits in one run, card-style 4-digit groups,
 *   or dotted/dashed/slashed groups, in each case with at least nine digits.
 *   Dates (eight digits) and amounts are left alone.
 * - Names: every owner-entered person name, display name and household name,
 *   as a whole phrase and, for person names, word by word (three letters or
 *   more), matched case- and accent-insensitively on word boundaries, so
 *   "Μαρία" also catches "ΜΑΡΙΑ".
 */

export type RedactionKind = "IBAN" | "ACCOUNT" | "NAME";
export type RedactionCounts = Record<RedactionKind, number>;

const IBAN_RE = /(?<![A-Za-z0-9])[A-Za-z]{2}\d{2}(?:[ -]?[A-Za-z0-9]{4}){2,7}(?:[ -]?[A-Za-z0-9]{1,3})?(?![A-Za-z0-9])/g;
const ACCOUNT_RE = /(?<!\d)(?:\d{9,}|\d{4}(?:[ -]\d{4}){2,4}|\d{2,}(?:[./-]\d{2,}){2,})(?!\d)/g;
const PLACEHOLDER_RE = /\[(IBAN|ACCOUNT|NAME)_(\d+)\]/g;

/** A pattern that finds IBAN-shaped text; exported so tests can assert on payloads. */
export const IBAN_PATTERN = /\b[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]{4}){2,7}(?:[ -]?[A-Z0-9]{1,3})?\b/i;

const digitCount = (value: string) => value.replace(/\D/g, "").length;

const STOP_WORDS = new Set(["THE", "AND", "HOUSEHOLD", "FAMILY", "HOME", "ΟΙΚΟΓΕΝΕΙΑ", "ΣΠΙΤΙ", "ΚΑΙ"]);

/** Uppercase without accents, the form names are compared in. */
export function foldName(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();
}

/** Turns owner-entered names into the phrases to look for, longest first. */
export function namePhrases(input: { people: string[]; households: string[] }): string[] {
  const phrases = new Set<string>();
  const add = (value: string) => {
    const folded = foldName(value).replace(/\s+/g, " ").trim();
    if (folded.length >= 3 && !STOP_WORDS.has(folded)) phrases.add(folded);
  };
  for (const person of input.people) {
    add(person);
    for (const token of person.split(/[^\p{L}]+/u)) add(token);
  }
  for (const household of input.households) add(household);
  return [...phrases].sort((a, b) => b.length - a.length);
}

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Folds text character by character, remembering where each folded character came from. */
function foldWithMap(text: string): { folded: string; start: number[]; end: number[] } {
  let folded = "";
  const start: number[] = [];
  const end: number[] = [];
  let offset = 0;
  for (const char of text) {
    const piece = foldName(char);
    for (let index = 0; index < piece.length; index += 1) {
      start.push(offset);
      end.push(offset + char.length);
    }
    folded += piece;
    offset += char.length;
  }
  return { folded, start, end };
}

export class Redactor {
  private readonly byValue = new Map<string, string>();
  private readonly byPlaceholder = new Map<string, string>();
  private readonly next: RedactionCounts = { IBAN: 0, ACCOUNT: 0, NAME: 0 };
  private readonly nameRe: RegExp | null;

  constructor(names: string[]) {
    this.nameRe =
      names.length > 0
        ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.map(escapeRegex).join("|")})(?![\\p{L}\\p{N}])`, "gu")
        : null;
  }

  private placeholder(kind: RedactionKind, value: string, key = value): string {
    const mapKey = `${kind}:${key}`;
    const existing = this.byValue.get(mapKey);
    if (existing) return existing;
    this.next[kind] += 1;
    const created = `[${kind}_${this.next[kind]}]`;
    this.byValue.set(mapKey, created);
    this.byPlaceholder.set(created, value);
    return created;
  }

  /** Distinct values replaced so far, per kind. */
  get counts(): RedactionCounts {
    return { ...this.next };
  }

  redactText(text: string): string {
    let out = text.replace(IBAN_RE, (match) =>
      digitCount(match.slice(2)) >= 8 ? this.placeholder("IBAN", match, match.replace(/[ -]/g, "").toUpperCase()) : match,
    );
    out = out.replace(ACCOUNT_RE, (match) => (digitCount(match) >= 9 ? this.placeholder("ACCOUNT", match, match.replace(/\D/g, "")) : match));
    if (this.nameRe) out = this.redactNames(out);
    return out;
  }

  private redactNames(text: string): string {
    const { folded, start, end } = foldWithMap(text);
    const spans: { from: number; to: number; key: string }[] = [];
    for (const match of folded.matchAll(this.nameRe!)) {
      const from = start[match.index];
      const to = end[match.index + match[0].length - 1];
      spans.push({ from, to, key: match[0] });
    }
    if (spans.length === 0) return text;
    let out = "";
    let cursor = 0;
    for (const span of spans) {
      out += text.slice(cursor, span.from) + this.placeholder("NAME", text.slice(span.from, span.to), span.key);
      cursor = span.to;
    }
    return out + text.slice(cursor);
  }

  /** Redacts every string value of a JSON-like structure; keys, numbers and booleans are kept. */
  redactValue<T>(value: T): T {
    if (typeof value === "string") return this.redactText(value) as T;
    if (Array.isArray(value)) return value.map((entry) => this.redactValue(entry)) as T;
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, this.redactValue(entry)])) as T;
    }
    return value;
  }

  /** Puts the original values back into every string of the model's answer. */
  restore<T>(value: T): T {
    if (typeof value === "string") {
      return value.replace(PLACEHOLDER_RE, (match) => this.byPlaceholder.get(match) ?? match) as T;
    }
    if (Array.isArray(value)) return value.map((entry) => this.restore(entry)) as T;
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, this.restore(entry)])) as T;
    }
    return value;
  }

  /**
   * Redacts a user message. The tasks send pretty-printed JSON, so string values
   * are redacted structurally and re-serialised the same way; anything else is
   * treated as plain text.
   */
  redactMessage(content: string): string {
    try {
      const parsed: unknown = JSON.parse(content);
      if (parsed && typeof parsed === "object") return JSON.stringify(this.redactValue(parsed), null, 2);
    } catch {
      // not JSON: plain text below
    }
    return this.redactText(content);
  }
}
