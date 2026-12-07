import { buildExport } from "@/lib/server/export";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const { csv, count } = buildExport({
    status: params.get("status") ?? "all",
    accountId: params.get("accountId") ?? undefined,
    from: params.get("from") ?? undefined,
    to: params.get("to") ?? undefined,
    q: params.get("q") ?? undefined,
  });

  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(`\uFEFF${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="ledgerlens-${stamp}-${count}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
