import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { accounts } from "@/db/schema";
import { isCsvEncoding } from "@/lib/ingest/encodings";
import { bufferBodyWithCap, MAX_UPLOAD_BYTES } from "@/lib/ingest/limits";
import { convertUpload, storeStatement } from "@/lib/server/imports";
import { discardUploadedStatement } from "@/lib/server/statements";
import { bad, fail, json } from "@/lib/server/http";

/**
 * Upload a statement. Optional fields: `sheet` (which workbook sheet to read),
 * `encoding` (how to decode a CSV, `auto` by default) and `replaceStatementId`
 * (an earlier, not yet imported upload of the same file to drop, used when the
 * owner picks another sheet or encoding).
 */
export async function POST(request: Request) {
  try {
    // Stop reading as soon as the body is too big, before anything is parsed or buffered whole.
    const form = await (await bufferBodyWithCap(request)).formData();
    const file = form.get("file");
    const accountId = String(form.get("accountId") ?? "").trim();
    const sheet = String(form.get("sheet") ?? "").trim();
    const encoding = String(form.get("encoding") ?? "auto").trim() || "auto";
    const replaceStatementId = String(form.get("replaceStatementId") ?? "").trim();

    if (!(file instanceof File)) return bad("Attach a CSV or XLSX file");
    if (!accountId) return bad("Choose an account");
    if (file.size > MAX_UPLOAD_BYTES) return bad("That file is larger than 6 MB", 413);
    if (!isCsvEncoding(encoding)) return bad("Unsupported encoding", 422);
    if (sheet.length > 200) return bad("Sheet name is too long", 422);

    const account = getDb().select().from(accounts).where(eq(accounts.id, accountId)).get();
    if (!account) return bad("Unknown account", 404);

    const converted = await convertUpload(Buffer.from(await file.arrayBuffer()), file.name || "", {
      sheet: sheet || undefined,
      encoding,
    });
    if (replaceStatementId && converted.csv.trim()) discardUploadedStatement(replaceStatementId, accountId);
    return json(storeStatement({ accountId, filename: file.name, converted }));
  } catch (error) {
    return fail(error);
  }
}
