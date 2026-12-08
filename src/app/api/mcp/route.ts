import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { buildMcpServer } from "@/lib/mcp/server";
import { authenticateToken, rateLimit, recordAudit } from "@/lib/mcp/tokens";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY = 1_000_000;

function rpc(status: number, code: number, message: string, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code, message } }), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

/** Method and tool name of a JSON-RPC call (or batch); never the arguments. */
function describeCall(text: string): { method: string | null; tool: string | null } {
  try {
    const parsed = JSON.parse(text);
    const first = Array.isArray(parsed) ? parsed[0] : parsed;
    const method = typeof first?.method === "string" ? first.method.slice(0, 80) : null;
    const tool = method === "tools/call" && typeof first?.params?.name === "string" ? first.params.name.slice(0, 80) : null;
    return { method, tool };
  } catch {
    return { method: null, tool: null };
  }
}

/**
 * Stateless streamable-HTTP MCP endpoint. A fresh server per request keeps the surface
 * read-only. Each call needs a live named token (stored hashed), is rate limited per token
 * and is recorded in the audit log without its arguments.
 */
export async function POST(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const bearer = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  const token = authenticateToken(bearer);
  if (!token) {
    recordAudit({ tokenId: null, method: null, tool: null, status: 401 });
    return rpc(401, -32001, "Unauthorized: send Authorization: Bearer <token>");
  }

  const wait = rateLimit(token.id);
  if (wait > 0) {
    recordAudit({ tokenId: token.id, method: null, tool: null, status: 429 });
    return rpc(429, -32002, `Rate limit exceeded; retry in ${wait} seconds`, { "retry-after": String(wait) });
  }

  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY) return rpc(413, -32003, "Request too large");
  const text = await request.text();
  if (text.length > MAX_BODY) return rpc(413, -32003, "Request too large");
  const { method, tool } = describeCall(text);

  const server = buildMcpServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  const response = await transport.handleRequest(
    new Request(request.url, { method: "POST", headers: request.headers, body: text }),
  );
  recordAudit({ tokenId: token.id, method, tool, status: response.status });
  return response;
}

export async function GET() {
  return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
}

export async function DELETE() {
  return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
}
