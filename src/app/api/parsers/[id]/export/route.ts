import { exportParser } from "@/lib/server/parser-share";
import { fail } from "@/lib/server/http";

/** Downloads the parser as a shareable JSON file: prompt and spec only, scrubbed of statement values and names. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { file, filename } = exportParser(id);
    return new Response(`${JSON.stringify(file, null, 2)}\n`, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return fail(error);
  }
}
