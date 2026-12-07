import { z } from "zod";
import { ruleMatcherSchema, testMatcher } from "@/lib/rules/engine";
import { ruleTargets } from "@/lib/server/rules";
import { fail, json, readJson } from "@/lib/server/http";

const bodySchema = z.object({
  matcher: ruleMatcherSchema,
  categoryPath: z.string().optional(),
  limit: z.number().int().min(10).max(5000).optional(),
});

export async function POST(request: Request) {
  try {
    const body = bodySchema.parse(await readJson(request));
    const targets = ruleTargets(body.limit ?? 1500);
    const test = testMatcher(body.matcher, targets, body.categoryPath);
    return json({ test });
  } catch (error) {
    return fail(error);
  }
}
