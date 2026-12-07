import { z } from "zod";
import { dismissTransfer } from "@/lib/server/transfers";
import { bad, fail, json, readJson } from "@/lib/server/http";

const bodySchema = z.object({
  debitId: z.string().min(1),
  creditId: z.string().min(1),
});

export async function POST(request: Request) {
  try {
    const body = bodySchema.parse(await readJson(request));
    if (!dismissTransfer(body.debitId, body.creditId)) {
      return bad("This pair is already confirmed", 409);
    }
    return json({ dismissed: true });
  } catch (error) {
    return fail(error);
  }
}
