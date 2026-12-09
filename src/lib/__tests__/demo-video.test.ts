import { describe, expect, it } from "vitest";
import { answer, catalogue, demoStatement, loadReplay } from "../../../scripts/demo-replay";
import { parserDraftSchema, suggestionSchema } from "@/lib/ai/tasks";
import { applyParserSpec } from "@/lib/parser/apply";
import { guessSpec } from "@/lib/parser/guess";
import { parserSpecSchema } from "@/lib/parser/spec";
import { flattenSeed } from "@/lib/taxonomy/tree";

/**
 * The demo video (scripts/demo-video.ts) uploads a synthetic statement and replays recorded model
 * answers. These checks keep the fixtures honest: the statement parses with the replayed parser,
 * and every replayed answer would pass the app's own validation.
 */

const replay = loadReplay();
const csv = demoStatement();

const system = (start: string) => ({ role: "system", content: `${start} …` });

describe("demo video fixtures", () => {
  it("parses the demo statement with the replayed parser spec", () => {
    const draft = parserDraftSchema.parse(replay.parser.draft);
    const result = applyParserSpec(csv, parserSpecSchema.parse(draft.spec));
    expect(result.transactions).toHaveLength(15);
    expect(result.anomalies).toEqual([]);
    expect(result.transactions[0]).toMatchObject({ postedAt: "2026-03-02", amountCents: -2340 });
    const refund = result.transactions.find((row) => row.description.startsWith("REFUND"));
    expect(refund?.amountCents).toBe(380);
  });

  it("is a layout the built-in heuristics cannot read, so the demo needs the model", () => {
    expect(applyParserSpec(csv, guessSpec(csv).spec).transactions).toHaveLength(0);
  });

  it("answers the parser author with a draft that validates", () => {
    const reply = answer(replay, { messages: [system("You are a parser author"), { role: "user", content: "{}" }] });
    expect(reply).not.toBeNull();
    expect(parserDraftSchema.safeParse(reply?.content).success).toBe(true);
  });

  it("suggests only existing category paths, one per uncovered row", () => {
    const leaves = new Set(flattenSeed().map((category) => category.path));
    const transactions = [
      { index: 0, description: "POS HARBOR BAKERY" },
      { index: 1, description: "POS GREENLEAF PHARMACY" },
      { index: 2, description: "CITY CINEMA ONLINE" },
      { index: 3, description: "NORTHWIND ELECTRIC DD" },
      { index: 4, description: "POS HARBOR BAKERY" },
      { index: 5, description: "SOMETHING ELSE" },
    ];
    const reply = answer(replay, {
      messages: [system("You categorise"), { role: "user", content: JSON.stringify({ transactions }) }],
    });
    const parsed = suggestionSchema.parse(reply?.content);
    expect(parsed.suggestions.map((entry) => entry.index)).toEqual([0, 1, 2, 3, 4]);
    for (const entry of parsed.suggestions) expect(leaves.has(entry.categoryPath), entry.categoryPath).toBe(true);
  });

  it("prices every replayed call consistently with the catalogue", () => {
    const [model] = catalogue(replay).data;
    expect(model.id).toBe(replay.model);
    for (const { usage } of [replay.parser, replay.categorize]) {
      const priced =
        usage.prompt_tokens * Number(model.pricing.prompt) + usage.completion_tokens * Number(model.pricing.completion);
      expect(usage.cost).toBeCloseTo(priced, 9);
      expect(usage.cost).toBeGreaterThan(0);
    }
  });

  it("has no answer for tasks the demo never runs", () => {
    expect(answer(replay, { messages: [system("You turn a household finance rule")] })).toBeNull();
  });
});
