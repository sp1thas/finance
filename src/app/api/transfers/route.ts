import { z } from "zod";
import { confirmTransfer } from "@/lib/server/transfers";
import { bad, fail, json, readJson } from "@/lib/server/http";

const bodySchema = z.object({
  debitId: z.string().min(1),
  creditId: z.string().min(1),
  score: z.number().min(0).max(100).optional(),
  method: z.enum(["manual", "suggested"]).optional(),
});

export async function POST(request: Request) {
  try {
    const body = bodySchema.parse(await readJson(request));
    const result = confirmTransfer(body);
    if (!result.ok) return bad(result.error, 422);
    return json({ transferId: result.transferId }, 201);
  } catch (error) {
    return fail(error);
  }
}
