import { endSession } from "@/lib/auth/cookies";
import { fail, json } from "@/lib/server/http";

/** Deletes this browser's server-side session and clears its cookie (#116). */
export async function POST(request: Request) {
  try {
    return endSession(json({ ok: true }), request);
  } catch (error) {
    return fail(error);
  }
}
