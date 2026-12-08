import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { jsonRequest, readBody, useTempHome } from "./helpers";

type Mods = {
  db: ReturnType<typeof import("@/db").getDb>;
  schema: typeof import("@/db/schema");
  server: typeof import("@/lib/server/espending");
  context: typeof import("@/lib/server/context");
  route: typeof import("@/app/api/espending/route");
};
let m: Mods;

beforeAll(async () => {
  useTempHome("espending");
  m = {
    db: (await import("@/db")).getDb(),
    schema: await import("@/db/schema"),
    server: await import("@/lib/server/espending"),
    context: await import("@/lib/server/context"),
    route: await import("@/app/api/espending/route"),
  };
  const now = new Date().toISOString();
  m.db.insert(m.schema.accounts).values([
    { id: "a-check", org: "Example Bank", person: "Demo Person", type: "checking", currency: "EUR", createdAt: now },
    { id: "a-save", org: "Example Bank", person: "Demo Person", type: "savings", currency: "EUR", createdAt: now },
    { id: "b-card", org: "Sample Card Co", person: "Other Person", type: "card", currency: "EUR", createdAt: now },
  ]).run();
  m.db.insert(m.schema.transfers).values({ id: "tr1", debitTransactionId: "x-out", creditTransactionId: "x-in", createdAt: now }).run();

  const rows: [string, string, string, number, string | null, string | null][] = [
    ["g1", "a-check", "2026-02-01", -150_000, "Expenses:Food:Food:Ready-made-food:Supermarket", null],
    ["d1", "a-check", "2026-03-01", -10_000, "Expenses:Health:Outpatient-care:Dental-services", null],
    ["u1", "a-check", "2026-04-01", -7_000, null, null],
    ["x-out", "a-check", "2026-05-01", -300_000, "Equity:Internal-transfer:Account-transfer", "tr1"],
    ["x-in", "a-save", "2026-05-01", 300_000, "Equity:Internal-transfer:Account-transfer", "tr1"],
    ["s1", "a-check", "2026-01-31", 250_000, "Income:Salary:Net-salary", null],
    ["old", "a-check", "2025-12-31", -99_000, "Expenses:Food:Food:Ready-made-food:Supermarket", null],
    ["b1", "b-card", "2026-06-01", -40_000, "Expenses:Restaurants", null],
  ];
  m.db.insert(m.schema.transactions).values(
    rows.map(([id, accountId, postedAt, amountCents, categoryPath, transferId]) => ({
      id,
      accountId,
      postedAt,
      amountCents,
      categoryPath,
      transferId,
      fingerprint: `fp-${id}`,
      similarityKey: `sk-${id}`,
      description: `ROW ${id}`,
      status: categoryPath ? "approved" : "uncategorized",
      createdAt: now,
      updatedAt: now,
    })),
  ).run();
  m.context.savePerson("Demo Person", { netSalaryAnnualCents: 1_800_000, variablePayAnnualCents: 200_000 });
});

describe("e-spending report", () => {
  it("estimates a year from Context income and the ledger, without internal transfers", () => {
    const report = m.server.eSpendingReport(2026, "2026-12-08");
    expect(report.assumed).toBe(false);
    expect(report.internalTransferCount).toBe(2);
    expect(report.time.weeksLeft).toBe(3);
    const demo = report.people.find((person) => person.person === "Demo Person")!;
    expect(demo.contextIncomeCents).toBe(2_000_000);
    expect(demo.requiredCents).toBe(600_000);
    expect(demo.countedCents).toBe(170_000);
    expect(demo.shortfallCents).toBe(430_000);
    expect(demo.rows.map((row) => row.id).sort()).toEqual(["d1", "g1", "u1"]);
    const other = report.people.find((person) => person.person === "Other Person")!;
    expect(other.requiredCents).toBeNull();
    expect(report.jointShortfallCents).toBeNull();
  });

  it("applies the owner's item and person choices", async () => {
    let response = await m.route.PATCH(jsonRequest("PATCH", "/api/espending", { scope: "item", transactionId: "u1", choice: "include" }));
    expect(response.status).toBe(200);
    response = await m.route.PATCH(jsonRequest("PATCH", "/api/espending", { scope: "item", transactionId: "g1", choice: "exclude" }));
    expect(response.status).toBe(200);
    response = await m.route.PATCH(
      jsonRequest("PATCH", "/api/espending", { scope: "person", person: "Other Person", taxableIncomeCents: 100_000, exempt: false }),
    );
    expect(response.status).toBe(200);

    let report = m.server.eSpendingReport(2026, "2026-12-08");
    let demo = report.people.find((person) => person.person === "Demo Person")!;
    expect(demo.countedCents).toBe(27_000);
    const other = report.people.find((person) => person.person === "Other Person")!;
    expect(other).toMatchObject({ incomeOverridden: true, requiredCents: 30_000, surplusCents: 10_000 });
    expect(report.jointShortfallCents).toBe(573_000 - 10_000);

    await m.route.PATCH(jsonRequest("PATCH", "/api/espending", { scope: "item", transactionId: "g1", choice: "auto" }));
    await m.route.PATCH(jsonRequest("PATCH", "/api/espending", { scope: "person", person: "Demo Person", exempt: true }));
    report = m.server.eSpendingReport(2026, "2026-12-08");
    demo = report.people.find((person) => person.person === "Demo Person")!;
    expect(demo).toMatchObject({ exempt: true, requiredCents: 0, countedCents: 177_000 });
    expect(m.server.loadChoices().people["Demo Person"]).toEqual({ taxableIncomeCents: null, exempt: true });
  });

  it("serves the estimate without the row lists and validates input", async () => {
    let response = await m.route.GET(new Request("http://localhost:3000/api/espending?year=2026"));
    const body = await readBody<{ year: number; people: { person: string; rowCount: number; rows?: unknown }[] }>(response);
    expect(body.year).toBe(2026);
    expect(body.people[0].rows).toBeUndefined();
    expect(body.people.find((person) => person.person === "Demo Person")?.rowCount).toBe(3);

    response = await m.route.GET(new Request("http://localhost:3000/api/espending"));
    expect(response.status).toBe(200);
    response = await m.route.GET(new Request("http://localhost:3000/api/espending?year=abc"));
    expect(response.status).toBe(422);
    response = await m.route.PATCH(jsonRequest("PATCH", "/api/espending", { scope: "item", transactionId: "g1", choice: "maybe" }));
    expect(response.status).toBe(422);
  });

  it("survives a corrupted settings row", () => {
    m.db
      .update(m.schema.settings)
      .set({ value: "{not json" })
      .where(eq(m.schema.settings.key, m.server.ESPENDING_SETTINGS_KEY))
      .run();
    expect(m.server.loadChoices()).toEqual({ excluded: [], included: [], people: {} });
  });

  it("ignores malformed stored values", () => {
    m.db
      .update(m.schema.settings)
      .set({ value: JSON.stringify({ excluded: ["a", 3], included: "x", people: { p: null, q: { taxableIncomeCents: 1.5, exempt: "yes" } } }) })
      .where(eq(m.schema.settings.key, m.server.ESPENDING_SETTINGS_KEY))
      .run();
    expect(m.server.loadChoices()).toEqual({ excluded: ["a"], included: [], people: { q: { taxableIncomeCents: null, exempt: false } } });
  });
});
