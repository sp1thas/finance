import { createToken } from "@/lib/mcp/tokens";
import { fail, json, readJson } from "@/lib/server/http";

/** Create a named read-only token. The plaintext is returned once and never stored. */
export async function POST(request: Request) {
  try {
    const body = await readJson<{ name?: unknown }>(request);
    const { token, record } = createToken(typeof body.name === "string" ? body.name : "");
    return json({ token, record }, 201);
  } catch (error) {
    return fail(error);
  }
}
