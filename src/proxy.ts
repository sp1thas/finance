import { NextResponse, type NextRequest } from "next/server";
import { SchemaTooNewError } from "@/db/backup";
import { isSameOrigin } from "@/lib/auth/origin";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { validateSession } from "@/lib/auth/sessions";
import { ensureSetupCode, hasSetupCode } from "@/lib/auth/setup-code";
import { isConfigured, seedPasswordFromEnv } from "@/lib/auth/store";

const PUBLIC_PAGES = new Set(["/login", "/setup"]);
const PUBLIC_API = new Set(["/api/auth/login", "/api/auth/logout", "/api/auth/setup"]);
/** Signed-in pages that render without the app chrome, such as the printable report. */
const BARE_PAGES = new Set(["/reports/print"]);
/** The MCP endpoint is for non-browser clients and has its own bearer token. */
const MCP_ENDPOINT = "/api/mcp";
/** Container healthcheck: unauthenticated, answers only `{ ok }` (src/app/api/health/route.ts). */
const HEALTH_ENDPOINT = "/api/health";

function deny(request: NextRequest, status: number, message: string) {
  if (request.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: message }, { status });
  return new NextResponse(message, { status });
}

export async function proxy(request: NextRequest) {
  try {
    return await guard(request);
  } catch (error) {
    // A database from a newer Pennyloom is refused on open; say so instead of a generic 500.
    if (error instanceof SchemaTooNewError) return deny(request, error.status, error.message);
    throw error;
  }
}

async function guard(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === MCP_ENDPOINT) return NextResponse.next();
  // Only reads skip sign-in here; any other method on it goes through the normal checks below.
  if (pathname === HEALTH_ENDPOINT && (request.method === "GET" || request.method === "HEAD")) {
    return NextResponse.next();
  }

  const origin = {
    origin: request.headers.get("origin"),
    referer: request.headers.get("referer"),
    host: request.headers.get("host"),
  };
  if (!isSameOrigin(request.method, origin)) return deny(request, 403, "Cross-origin request blocked");

  await seedPasswordFromEnv();
  const isApi = pathname.startsWith("/api/");
  const isPublic = PUBLIC_PAGES.has(pathname) || PUBLIC_API.has(pathname);

  if (!isConfigured()) {
    // Normally printed at startup (src/instrumentation.ts); this covers a database emptied since.
    if (!hasSetupCode()) await ensureSetupCode();
    if (pathname === "/setup" || pathname === "/api/auth/setup") return withBareLayout(request);
    if (isApi) return NextResponse.json({ error: "Setup required: open /setup first" }, { status: 401 });
    return NextResponse.redirect(new URL("/setup", request.url));
  }

  if (isPublic) return withBareLayout(request);

  if (validateSession(request.cookies.get(SESSION_COOKIE)?.value)) {
    return forward(request, BARE_PAGES.has(pathname));
  }

  if (isApi) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const login = new URL("/login", request.url);
  if (pathname !== "/") login.searchParams.set("next", pathname + request.nextUrl.search);
  return NextResponse.redirect(login);
}

/** Login and setup render without the app chrome (sidebar, ledger counts). */
function withBareLayout(request: NextRequest) {
  return forward(request, PUBLIC_PAGES.has(request.nextUrl.pathname));
}

/** Always overwrites the marker header, so a client cannot set it itself. */
function forward(request: NextRequest, bare: boolean) {
  const headers = new Headers(request.headers);
  headers.delete("x-pennyloom-bare");
  if (bare) headers.set("x-pennyloom-bare", "1");
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
