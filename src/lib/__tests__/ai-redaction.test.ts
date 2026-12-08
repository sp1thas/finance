import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { IBAN_PATTERN, Redactor, foldName, namePhrases } from "@/lib/ai/redact";
import { jsonRequest, mockOpenRouter, readBody, useTempHome, userPayload } from "./helpers";

// Synthetic values only. The IBANs follow the format; none is a real account.
const IBAN_SPACED = "GR16 0110 1250 0000 0001 2300 695";
const IBAN_COMPACT = "DE89370400440532013000";
const CARD = "4111 1111 1111 1111";

describe("Redactor", () => {
  it("replaces IBANs, account numbers and card numbers with stable placeholders", () => {
    const redactor = new Redactor([]);
    const out = redactor.redactText(`TRANSFER TO ${IBAN_SPACED} REF 123456789 CARD ${CARD} AGAIN ${IBAN_SPACED.replace(/ /g, "")}`);
    expect(out).toBe("TRANSFER TO [IBAN_1] REF [ACCOUNT_1] CARD [ACCOUNT_2] AGAIN [IBAN_1]");
    expect(redactor.counts).toEqual({ IBAN: 1, ACCOUNT: 2, NAME: 0 });
    expect(redactor.redactText(`sepa ${IBAN_COMPACT.toLowerCase()}`)).toBe("sepa [IBAN_2]");
    expect(redactor.redactText("ACC 0026.0123.45.0200123456")).toBe("ACC [ACCOUNT_3]");
    expect(redactor.redactText("REF123456789012")).toBe("REF[ACCOUNT_4]");
  });

  it("leaves dates, amounts, short numbers and ordinary words alone", () => {
    const redactor = new Redactor([]);
    for (const text of [
      "CARD PAYMENT 2026-01-02 12:30",
      "02/09/2025 SUPERMARKET",
      "AMOUNT 1.234,56 EUR",
      "POS 12345678",
      "ON12 THE STORE WAS OPEN",
      "AB12 CDEF GHIJ KLMN",
      "CARD XXXX XXXX XXXX 1234",
    ]) {
      expect(redactor.redactText(text)).toBe(text);
    }
  });

  it("matches the household's names case- and accent-insensitively on word boundaries", () => {
    const phrases = namePhrases({ people: ["Μαρία Παπαδοπούλου", "Demo Person", "Al"], households: ["The Example Household"] });
    expect(phrases).toContain("ΜΑΡΙΑ ΠΑΠΑΔΟΠΟΥΛΟΥ");
    expect(phrases).toContain("ΜΑΡΙΑ");
    expect(phrases).toContain("DEMO");
    expect(phrases).toContain("THE EXAMPLE HOUSEHOLD");
    expect(phrases).not.toContain("AL"); // too short to match safely
    expect(phrases).not.toContain("THE"); // household names are matched whole, never word by word
    const redactor = new Redactor(phrases);
    expect(redactor.redactText("ΜΕΤΑΦΟΡΑ ΠΡΟΣ ΜΑΡΙΑ ΠΑΠΑΔΟΠΟΥΛΟΥ")).toBe("ΜΕΤΑΦΟΡΑ ΠΡΟΣ [NAME_1]");
    expect(redactor.redactText("Πληρωμή μαρία")).toBe("Πληρωμή [NAME_2]");
    expect(redactor.redactText("TRANSFER FROM DEMO PERSON")).toBe("TRANSFER FROM [NAME_3]");
    expect(redactor.redactText("DEMONSTRATION LTD")).toBe("DEMONSTRATION LTD"); // not a whole word
    expect(redactor.redactText("Gift for the example household")).toBe("Gift for [NAME_4]");
    expect(foldName("Ελένη")).toBe("ΕΛΕΝΗ");
  });

  it("redacts JSON string values only, keeps the formatting, and restores answers", () => {
    const redactor = new Redactor(namePhrases({ people: ["Demo Person"], households: [] }));
    const payload = { transactions: [{ index: 0, amount: 123456789, description: `TO DEMO PERSON ${IBAN_COMPACT}` }], description: "keys stay" };
    const sent = redactor.redactMessage(JSON.stringify(payload, null, 2));
    expect(sent).toBe(JSON.stringify({ ...payload, transactions: [{ index: 0, amount: 123456789, description: "TO [NAME_1] [IBAN_1]" }] }, null, 2));
    expect(redactor.redactMessage(`plain ${IBAN_COMPACT}`)).toBe("plain [IBAN_1]");
    expect(redactor.restore({ reason: "Transfer to [NAME_1] at [IBAN_1]", list: ["[NAME_9]"], n: 1, flag: true })).toEqual({
      reason: `Transfer to DEMO PERSON at ${IBAN_COMPACT}`,
      list: ["[NAME_9]"],
      n: 1,
      flag: true,
    });
  });
});

describe("payload preview and redaction end to end", () => {
  let settings: typeof import("@/lib/settings");
  let db: ReturnType<typeof import("@/db").getDb>;
  let schema: typeof import("@/db/schema");
  let suggest: typeof import("@/app/api/suggest/route");
  let compile: typeof import("@/app/api/rules/compile/route");
  let leaf = "";

  type Preview = { preflight: { requests: { url: string; body: unknown }[]; redaction: Record<string, number> | null } };

  beforeAll(async () => {
    useTempHome("ai-redaction");
    settings = await import("@/lib/settings");
    db = (await import("@/db")).getDb();
    schema = await import("@/db/schema");
    suggest = await import("@/app/api/suggest/route");
    compile = await import("@/app/api/rules/compile/route");
    leaf = (await import("@/lib/server/categories")).terminalCategories()[0].path;
    const now = new Date().toISOString();
    db.insert(schema.accounts).values({ id: "acc", org: "Example Bank", person: "Demo Person", type: "checking", currency: "EUR", createdAt: now }).run();
    db.insert(schema.personContext).values({ person: "demo-partner", displayName: "Ελένη Δοκιμή", updatedAt: now }).run();
    const rows = [
      ["t1", `SEPA TRANSFER TO ${IBAN_SPACED} ΕΛΕΝΗ ΔΟΚΙΜΗ`],
      ["t2", `CARD ${CARD} CORNER GROCER`],
      ["t3", `STANDING ORDER DEMO PERSON ${IBAN_COMPACT} REF 987654321`],
    ];
    rows.forEach(([id, description], index) => {
      db.insert(schema.transactions)
        .values({ id, accountId: "acc", fingerprint: `fp-${id}`, similarityKey: `sk-${index}`, postedAt: "2026-01-05", amountCents: -1000, currency: "EUR", description, counterparty: "", status: "uncategorized", createdAt: now, updatedAt: now })
        .run();
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.OPENROUTER_API_KEY;
    settings.saveSettings({ redactBeforeSending: false });
  });

  const echoReasons = () =>
    mockOpenRouter((body) => {
      if (!body.messages) return { data: [] }; // the catalogue request of a dry run
      const sent = userPayload(body) as { transactions: { index: number; description: string }[] };
      return {
        suggestions: sent.transactions.map((row) => ({ index: row.index, categoryPath: leaf, confidence: 0.5, reason: `Seen: ${row.description}` })),
      };
    });

  for (const redact of [false, true]) {
    it(`the preview is exactly the payload that is sent (redaction ${redact ? "on" : "off"})`, async () => {
      process.env.OPENROUTER_API_KEY = "k";
      settings.saveSettings({ redactBeforeSending: redact });
      const { fetch } = echoReasons();
      const ids = ["t1", "t2", "t3"];
      const preview = await readBody<Preview>(await suggest.POST(jsonRequest("POST", "/api/suggest", { ids, dryRun: true })));
      fetch.mockClear();
      await suggest.POST(jsonRequest("POST", "/api/suggest", { ids }));
      const sent = fetch.mock.calls.map(([url, init]) => ({ url: String(url), body: JSON.parse(String((init as RequestInit).body)) }));
      expect(sent).toHaveLength(1);
      expect(sent).toEqual(preview.preflight.requests);
      expect(preview.preflight.redaction === null).toBe(!redact);
    });
  }

  it("with redaction off, the raw values go out (the default is unchanged)", async () => {
    process.env.OPENROUTER_API_KEY = "k";
    const { fetch } = echoReasons();
    await suggest.POST(jsonRequest("POST", "/api/suggest", { ids: ["t1"] }));
    expect(String((fetch.mock.calls[0][1] as RequestInit).body)).toMatch(IBAN_PATTERN);
  });

  it("with redaction on, no IBAN, account number or household name leaves, and answers are restored locally", async () => {
    process.env.OPENROUTER_API_KEY = "k";
    settings.saveSettings({ redactBeforeSending: true });
    db.update(schema.transactions).set({ status: "uncategorized", categoryPath: null, reason: null }).run();
    const { fetch } = echoReasons();
    const ids = ["t1", "t2", "t3"];
    const preview = await readBody<Preview>(await suggest.POST(jsonRequest("POST", "/api/suggest", { ids, dryRun: true })));
    expect(preview.preflight.redaction).toEqual({ IBAN: 2, ACCOUNT: 2, NAME: 2 });
    fetch.mockClear();
    await suggest.POST(jsonRequest("POST", "/api/suggest", { ids }));
    const outbound = fetch.mock.calls.map(([, init]) => String((init as RequestInit).body)).join("\n");
    expect(outbound).not.toMatch(IBAN_PATTERN);
    for (const secret of ["GR16", "DE89", "4111", "987654321", "DEMO PERSON", "ΕΛΕΝΗ", "ΔΟΚΙΜΗ"]) expect(outbound).not.toContain(secret);
    expect(outbound).toContain("[IBAN_1]");
    expect(outbound).toContain("CORNER GROCER"); // merchants stay visible
    const reasons = db.select().from(schema.transactions).all().map((row) => row.reason ?? "");
    expect(reasons.some((reason) => reason.includes(IBAN_SPACED))).toBe(true);
    expect(reasons.some((reason) => reason.includes("ΕΛΕΝΗ ΔΟΚΙΜΗ"))).toBe(true);
    expect(reasons.join(" ")).not.toMatch(/\[(IBAN|ACCOUNT|NAME)_\d+\]/);
  });

  it("restores placeholders the model puts into a compiled rule matcher", async () => {
    process.env.OPENROUTER_API_KEY = "k";
    settings.saveSettings({ redactBeforeSending: true });
    const { calls } = mockOpenRouter((body) => {
      const sent = userPayload(body) as { ruleInPlainLanguage: string };
      expect(sent.ruleInPlainLanguage).toBe("Transfers to [NAME_1] are gifts");
      return { promptText: "Transfers to [NAME_1] are gifts", matcher: { all: [{ field: "description", op: "contains", value: "[NAME_1]" }] }, categoryPath: leaf };
    });
    const response = await readBody<{ draft: { promptText: string; matcher: { all: { value: string }[] } } }>(
      await compile.POST(jsonRequest("POST", "/api/rules/compile", { instruction: "Transfers to Ελένη Δοκιμή are gifts", categoryPath: leaf })),
    );
    expect(calls).toHaveLength(1);
    expect(response.draft.promptText).toBe("Transfers to Ελένη Δοκιμή are gifts");
    expect(response.draft.matcher.all[0].value).toBe("Ελένη Δοκιμή");
  });
});
