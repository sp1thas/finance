import { z } from "zod";
import { improveRulePrompt } from "@/lib/ai/tasks";
import { accountLabel, loadAccounts, terminalCategories } from "@/lib/server/categories";
import { loadRules } from "@/lib/server/rules";
import { fail, json, readJson } from "@/lib/server/http";

const bodySchema = z.object({
  prompt: z.string().min(3).max(2000),
  categoryPath: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const body = bodySchema.parse(await readJson(request));
    const result = await improveRulePrompt({
      prompt: body.prompt,
      categoryPath: body.categoryPath,
      categories: terminalCategories().map((category) => category.path),
      accounts: loadAccounts().map((account) => ({ id: account.id, label: accountLabel(account) })),
      existingRules: loadRules()
        .filter((rule) => rule.status !== "disabled")
        .slice(0, 20)
        .map((rule) => ({ prompt: rule.promptText, categoryPath: rule.categoryPath })),
    });
    return json(result);
  } catch (error) {
    return fail(error);
  }
}
