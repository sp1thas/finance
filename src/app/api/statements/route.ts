import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts } from "@/db/schema";
import { bufferBodyWithCap, MAX_UPLOAD_BYTES } from "@/lib/ingest/limits";
import { convertUpload, storeStatement } from "@/lib/server/imports";
import { bad, fail, json } from "@/lib/server/http";

export async function POST(request: Request) {
  try {
    // Stop reading as soon as the body is too big, before anything is parsed or buffered whole.
    const form = await (await bufferBodyWithCap(request)).formData();
    const file = form.get("file");
    const accountId = String(form.get("accountId") ?? "").trim();

    if (!(file instanceof File)) return bad("Attach a CSV or XLSX file");
    if (!accountId) return bad("Choose an account");
    if (file.size > MAX_UPLOAD_BYTES) return bad("That file is larger than 6 MB", 413);

    const account = getDb().select().from(accounts).where(eq(accounts.id, accountId)).get();
    if (!account) return bad("Unknown account", 404);

    const converted = await convertUpload(Buffer.from(await file.arrayBuffer()), file.name || "");
    return json(storeStatement({ accountId, filename: file.name, converted }));
  } catch (error) {
    return fail(error);
  }
}
