import { endSession } from "@/lib/auth/cookies";
import { json } from "@/lib/server/http";

export async function POST() {
  return endSession(json({ ok: true }));
}
