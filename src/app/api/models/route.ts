import { listOpenRouterModels } from "@/lib/ai/client";
import { json } from "@/lib/server/http";

export async function GET() {
  try {
    const models = await listOpenRouterModels();
    return json({ models });
  } catch (error) {
    return json({
      models: [],
      error: error instanceof Error ? error.message : "Could not reach OpenRouter",
    });
  }
}
