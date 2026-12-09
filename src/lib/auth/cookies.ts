import type { NextResponse } from "next/server";
import { SESSION_COOKIE, SESSION_TTL_SECONDS } from "./session";
import { createSession, revokeSession } from "./sessions";

function isHttps(request: Request): boolean {
  return request.headers.get("x-forwarded-proto") === "https" || new URL(request.url).protocol === "https:";
}

/** The session cookie value a request carries, if any. */
export function sessionCookieOf(request: Request): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) return rest.join("=") || null;
  }
  return null;
}

/** Records a new server-side session and sets its cookie. */
export function startSession(response: NextResponse, request: Request): NextResponse {
  response.cookies.set({
    name: SESSION_COOKIE,
    value: createSession(request.headers.get("user-agent")),
    httpOnly: true,
    sameSite: "strict",
    secure: isHttps(request),
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return response;
}

/** Clears the browser's cookie. Revoking the server-side session is up to the caller. */
export function clearSessionCookie(response: NextResponse): NextResponse {
  response.cookies.set({ name: SESSION_COOKIE, value: "", httpOnly: true, sameSite: "strict", path: "/", maxAge: 0 });
  return response;
}

/** Signs this browser out: deletes its server-side session, so a copy of the token stops working too. */
export function endSession(response: NextResponse, request: Request): NextResponse {
  revokeSession(sessionCookieOf(request));
  return clearSessionCookie(response);
}
