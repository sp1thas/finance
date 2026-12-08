import { describe, expect, it } from "vitest";
import { conditionMatches, ruleMatcherSchema } from "../rules/engine";
import { checkRegex, MAX_PATTERN_LENGTH, safeRegexTest } from "../rules/regex-guard";

// Assembled at runtime so static analysers do not flag the deliberately catastrophic literal.
const NESTED = ["(a+", ")+$"].join("");
const REDOS = [NESTED, "(a*)*$", "(a|a)+$", "(a|aa)+$", "(.*a){20}x", "(x+x+)+y", "^(([a-z])+.)+[A-Z]([a-z])+$", "(a+){2,}$", "(\\w+\\s?)*$"];
const SAFE = ["coffee", "^lidl\\b", "uber\\s+(eats|trip)", "amazon(\\.[a-z]+)?", "\\d{4}-\\d{2}", "(?:shell|bp|exxon)", "taxi|cab", "[a-z]+\\d*", "a{2,5}"];

const target = (description: string) => ({ description, counterparty: null, vendor: null, accountId: "a", amountCents: -100 });

describe("regex guard", () => {
  it.each(REDOS)("rejects %s", (pattern) => {
    expect(checkRegex(pattern).ok).toBe(false);
  });

  it.each(SAFE)("accepts %s", (pattern) => {
    expect(checkRegex(pattern)).toEqual({ ok: true });
  });

  it("rejects over-long, empty, invalid and backreference patterns", () => {
    expect(checkRegex("a".repeat(MAX_PATTERN_LENGTH + 1)).ok).toBe(false);
    expect(checkRegex("").ok).toBe(false);
    expect(checkRegex("(unclosed").ok).toBe(false);
    expect(checkRegex("(a)\\1").ok).toBe(false);
  });

  it("returns instantly for a known ReDoS pattern against a long hostile input", () => {
    const hostile = `${"a".repeat(5000)}!`;
    const start = performance.now();
    expect(safeRegexTest(NESTED, hostile)).toBe(false);
    expect(conditionMatches({ field: "description", op: "regex", value: NESTED }, target(hostile))).toBe(false);
    expect(performance.now() - start).toBeLessThan(200);
  });

  it("caps the text a safe pattern is run against", () => {
    expect(safeRegexTest("needle", `${"x".repeat(2000)}needle`)).toBe(false);
    expect(safeRegexTest("needle", `needle${"x".repeat(2000)}`)).toBe(true);
  });

  it("existing regex rules still match as before", () => {
    expect(conditionMatches({ field: "description", op: "regex", value: "^LIDL\\b" }, target("Lidl Athens 123"))).toBe(true);
    expect(conditionMatches({ field: "description", op: "regex", value: "uber\\s+(eats|trip)" }, target("UBER   TRIP help"))).toBe(true);
    expect(conditionMatches({ field: "description", op: "regex", value: "shell" }, target("BP station"))).toBe(false);
  });

  it("surfaces a clear validation error when a matcher holds an unsafe regex", () => {
    const parsed = ruleMatcherSchema.safeParse({ all: [{ field: "description", op: "regex", value: NESTED }] });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0].message).toMatch(/Rejected regex/);
  });
});
