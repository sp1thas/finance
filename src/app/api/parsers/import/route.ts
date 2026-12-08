import { z } from "zod";
import { PublicError } from "@/lib/errors";
import { bufferBodyWithCap } from "@/lib/ingest/limits";
import { MAX_PARSER_FILE_BYTES } from "@/lib/parser/share";
import { importParserFile } from "@/lib/server/parser-share";
import { fail, json } from "@/lib/server/http";

const bodySchema = z.object({
  accountId: z.string().trim().min(1, "Choose an account"),
  content: z.string(),
});

/**
 * Imports a parser file into an account as a draft. The body is JSON
 * `{ accountId, content }`, with the file's text as `content`; it is capped
 * before it is read whole, and the file is validated before anything is stored.
 */
export async function POST(request: Request) {
  try {
    let text: string;
    try {
      // JSON escaping can grow the file text; leave room for it and check the file itself afterwards.
      text = await (await bufferBodyWithCap(request, MAX_PARSER_FILE_BYTES * 2)).text();
    } catch (error) {
      if (error instanceof PublicError && error.status === 413) {
        throw new PublicError("Parser files are limited to 64 KB", 413);
      }
      throw error;
    }
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw new PublicError("Request body must be JSON", 400);
    }
    const { accountId, content } = bodySchema.parse(body);
    return json({ parser: importParserFile(accountId, content) });
  } catch (error) {
    return fail(error);
  }
}
