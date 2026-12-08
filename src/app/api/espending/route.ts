import { z } from "zod";
import { eSpendingReport, setItemChoice, setPersonChoice } from "@/lib/server/espending";
import { fail, json, readJson } from "@/lib/server/http";

const body = z.union([
  z.object({
    scope: z.literal("item"),
    transactionId: z.string().trim().min(1).max(64),
    choice: z.enum(["include", "exclude", "auto"]),
  }),
  z.object({
    scope: z.literal("person"),
    person: z.string().trim().min(1).max(60),
    taxableIncomeCents: z.number().int().min(0).max(100_000_000).nullish(),
    exempt: z.boolean().optional(),
  }),
]);

const yearParam = z.coerce.number().int().min(2020).max(2100);

/** Read-only estimate for one tax year (default: the current one). */
export async function GET(request: Request) {
  try {
    const raw = new URL(request.url).searchParams.get("year");
    const year = raw ? yearParam.parse(raw) : new Date().getUTCFullYear();
    const report = eSpendingReport(year);
    return json({ ...report, people: report.people.map(({ rows, ...person }) => ({ ...person, rowCount: rows.length })) });
  } catch (error) {
    return fail(error);
  }
}

/** The owner's choices: count or leave out one transaction, or set a person's income or exemption. */
export async function PATCH(request: Request) {
  try {
    const parsed = body.parse(await readJson(request));
    if (parsed.scope === "item") {
      return json({ choices: setItemChoice(parsed.transactionId, parsed.choice) });
    }
    const patch: { taxableIncomeCents?: number | null; exempt?: boolean } = {};
    if (parsed.taxableIncomeCents !== undefined) patch.taxableIncomeCents = parsed.taxableIncomeCents;
    if (parsed.exempt !== undefined) patch.exempt = parsed.exempt;
    return json({ choices: setPersonChoice(parsed.person, patch) });
  } catch (error) {
    return fail(error);
  }
}
