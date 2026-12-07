import type { NextResponse } from "next/server";
import { createSessionToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "./session";
import { sessionSecret } from "./store";

function isHttps(request: Request): boolean {
  return request.headers.get("x-forwarded-proto") === "https" || new URL(request.url).protocol === "https:";
}

export function startSession(response: NextResponse, request: Request): NextResponse {
  response.cookies.set({
    name: SESSION_COOKIE,
    value: createSessionToken(sessionSecret()),
    httpOnly: true,
    sameSite: "strict",
    secure: isHttps(request),
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return response;
}

export function endSession(response: NextResponse): NextResponse {
  response.cookies.set({ name: SESSION_COOKIE, value: "", httpOnly: true, sameSite: "strict", path: "/", maxAge: 0 });
  return response;
}
