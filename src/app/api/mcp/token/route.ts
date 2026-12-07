import { rotateMcpToken } from "@/lib/settings";
import { fail, json } from "@/lib/server/http";

export async function POST() {
  try {
    return json({ token: rotateMcpToken() });
  } catch (error) {
    return fail(error);
  }
}
