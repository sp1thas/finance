import { z } from "zod";
import { Redactor } from "@/lib/ai/redact";
import { PublicError } from "@/lib/errors";
import { checkRegex } from "@/lib/rules/regex-guard";
import { readMatrix } from "./apply";
import { parserSpecSchema, type ParserSpec } from "./spec";

/**
 * Parser files: a parser as a shareable JSON file, prose prompt plus spec and
 * nothing else. No sample header, header signature, notes, model, ids or
 * account details are written; the prompt is scrubbed of values seen in the
 * account's statements and of IBANs, account numbers and owner-entered names.
 * Reading a file is defensive: size cap, JSON only, strict validation.
 */

export const PARSER_FILE_FORMAT = "pennyloom-parser";
export const PARSER_FILE_VERSION = 1;
export const MAX_PARSER_FILE_BYTES = 64 * 1024;
export const REDACTED = "[redacted]";

const MAX_DEPTH = 12;

export const parserFileSchema = z.object({
  format: z.literal(PARSER_FILE_FORMAT),
  version: z.literal(PARSER_FILE_VERSION),
  name: z.string().trim().max(120).optional(),
  prompt: z.string().trim().min(1).max(20_000),
  spec: parserSpecSchema,
});

export type ParserFile = z.infer<typeof parserFileSchema>;

/** Every string a spec needs to work (column names, template, status values, currency). */
function specStrings(spec: ParserSpec): Set<string> {
  const values = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value === "string" && value.trim()) values.add(value.trim().toLowerCase());
  };
  Object.values(spec.columns).forEach(add);
  add(spec.descriptionTemplate);
  add(spec.currency);
  spec.statusFilter?.keep.forEach(add);
  return values;
}

/**
 * The values in a statement that must not leave the machine: every cell except
 * the header row, including any preamble above it (where banks print the
 * account holder and number). Short cells and strings the spec itself needs
 * are kept, so the prompt still reads.
 */
export function statementValues(raw: string, spec: ParserSpec): string[] {
  const keep = specStrings(spec);
  const matrix = readMatrix(raw, spec);
  const header = new Set((matrix[spec.headerRow] ?? []).map((cell) => cell.trim().toLowerCase()));
  const values = new Set<string>();
  matrix.forEach((row, index) => {
    if (index === spec.headerRow) return;
    for (const cell of row) {
      const value = cell.replace(/^﻿/, "").trim();
      const folded = value.toLowerCase();
      if (value.length >= 4 && !keep.has(folded) && !header.has(folded)) values.add(value);
    }
  });
  return [...values];
}

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Replaces every given value (case-insensitive) and then IBANs, account numbers and names. */
export function redactPrompt(prompt: string, values: readonly string[], names: readonly string[]): string {
  let out = prompt;
  for (const value of [...values].sort((a, b) => b.length - a.length)) {
    if (!out.toLowerCase().includes(value.toLowerCase())) continue;
    out = out.replace(new RegExp(escapeRegex(value), "gi"), REDACTED);
  }
  return new Redactor([...names]).redactText(out);
}

/** Builds the file content for one parser. */
export function buildParserFile(
  parser: { name?: string; prompt: string; spec: ParserSpec },
  scrub: { values: readonly string[]; names: readonly string[] },
): ParserFile {
  return parserFileSchema.parse({
    format: PARSER_FILE_FORMAT,
    version: PARSER_FILE_VERSION,
    ...(parser.name ? { name: redactPrompt(parser.name, scrub.values, scrub.names).slice(0, 120) } : {}),
    prompt: redactPrompt(parser.prompt, scrub.values, scrub.names),
    spec: parser.spec,
  });
}

/** Rejects files nested deeper than any parser needs, before walking them. */
function depthOf(value: unknown, depth = 0): number {
  if (depth > MAX_DEPTH || value === null || typeof value !== "object") return depth;
  let deepest = depth;
  for (const child of Object.values(value)) {
    deepest = Math.max(deepest, depthOf(child, depth + 1));
    if (deepest > MAX_DEPTH) break;
  }
  return deepest;
}

/** Any string under a key that names a pattern or regex must pass the rule regex guard. */
function unsafePattern(value: unknown, key = ""): string | null {
  if (typeof value === "string") {
    if (!/pattern|regex/i.test(key)) return null;
    const check = checkRegex(value);
    return check.ok ? null : `${key}: ${check.reason}`;
  }
  if (value === null || typeof value !== "object") return null;
  for (const [childKey, child] of Object.entries(value)) {
    const found = unsafePattern(child, Array.isArray(value) ? key : childKey);
    if (found) return found;
  }
  return null;
}

/** Reads and validates a parser file. Every failure is a PublicError with a message for the owner. */
export function readParserFile(text: string): ParserFile {
  if (Buffer.byteLength(text, "utf8") > MAX_PARSER_FILE_BYTES) {
    throw new PublicError("Parser files are limited to 64 KB", 413);
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new PublicError("Not a JSON file", 422);
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    throw new PublicError("Not a Pennyloom parser file", 422);
  }
  if (depthOf(data) > MAX_DEPTH) throw new PublicError("The parser file is nested too deeply", 422);
  const record = data as Record<string, unknown>;
  if (record.format !== PARSER_FILE_FORMAT) {
    throw new PublicError(`Not a Pennyloom parser file (expected "format": "${PARSER_FILE_FORMAT}")`, 422);
  }
  if (record.version !== PARSER_FILE_VERSION) {
    throw new PublicError(`Unsupported parser file version (this Pennyloom reads version ${PARSER_FILE_VERSION})`, 422);
  }
  const pattern = unsafePattern(data);
  if (pattern) throw new PublicError(`Unsafe pattern in the parser file. ${pattern}`, 422);
  const parsed = parserFileSchema.safeParse(data);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 4)
      .map((issue) => `${issue.path.join(".") || "file"}: ${issue.message}`)
      .join("; ");
    throw new PublicError(`Invalid parser file. ${issues}`, 422);
  }
  return parsed.data;
}

/** A safe download name: ASCII letters, digits and dashes. */
export function parserFileName(label: string, version: number): string {
  const slug = label
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `pennyloom-parser-${slug || "bank"}-v${version}.json`;
}
