import { clearSessionCookie } from "@/lib/auth/cookies";
import { revokeAllSessions } from "@/lib/auth/sessions";
import { fail, json } from "@/lib/server/http";

/**
 * "Sign out everywhere" (#116): deletes every server-side session, this browser's included, so
 * every token issued so far is refused. The password is not changed. Behind the sign-in (proxy).
 */
export async function DELETE() {
  try {
    revokeAllSessions();
    return clearSessionCookie(json({ ok: true }));
  } catch (error) {
    return fail(error);
  }
}
