import type { Metadata } from "next";
import { Download } from "lucide-react";
import { Button, Card, CardBody, CardHeader, Input, PageHeader, Select, Stat } from "@/components/ui/primitives";
import { EXPORT_COLUMNS, buildExport } from "@/lib/server/export";
import { accountLabel, loadAccounts } from "@/lib/server/categories";
import { getFormat, getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("exportPage");
  return { title: t("metaTitle") };
}

export default async function ExportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const t = await getT("exportPage");
  const tc = await getT("common");
  const fmt = await getFormat();
  const value = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");

  const filters = {
    status: value("status") || "all",
    accountId: value("accountId"),
    from: value("from"),
    to: value("to"),
    q: value("q"),
  };

  const { preview, count } = buildExport(filters, 12);
  const accounts = loadAccounts().map((account) => ({ id: account.id, label: accountLabel(account) }));

  const query = new URLSearchParams();
  if (filters.status !== "all") query.set("status", filters.status);
  if (filters.accountId) query.set("accountId", filters.accountId);
  if (filters.from) query.set("from", filters.from);
  if (filters.to) query.set("to", filters.to);
  if (filters.q) query.set("q", filters.q);
  const href = `/api/export${query.toString() ? `?${query.toString()}` : ""}`;

  return (
    <>
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          <a
            href={href}
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-medium text-on-accent"
          >
            <Download className="h-4 w-4" />
            {t("downloadCsv")}
          </a>
        }
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Stat label={t("statRows")} value={fmt.number(count)} hint={t("statRowsHint")} />
        <Stat label={t("statColumns")} value={EXPORT_COLUMNS.length} hint={t("statColumnsHint")} />
        <Stat label={t("statFormat")} value="CSV" hint={t("statFormatHint")} />
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader title={t("filtersTitle")} description={t("filtersDescription")} />
          <CardBody>
            <form method="get" className="flex flex-wrap items-end gap-2">
              <label className="flex min-w-[200px] flex-1 flex-col gap-1.5">
                <span className="text-[11px] uppercase tracking-wider text-faint">{tc("search")}</span>
                <Input name="q" defaultValue={filters.q} placeholder={t("searchPlaceholder")} />
              </label>
              <label className="flex w-[160px] flex-col gap-1.5">
                <span className="text-[11px] uppercase tracking-wider text-faint">{tc("status")}</span>
                <Select name="status" defaultValue={filters.status}>
                  <option value="all">{tc("all")}</option>
                  <option value="approved">{tc("status.approved")}</option>
                  <option value="suggested">{tc("status.suggested")}</option>
                  <option value="uncategorized">{tc("status.uncategorized")}</option>
                  <option value="excluded">{tc("status.excluded")}</option>
                </Select>
              </label>
              <label className="flex w-[220px] flex-col gap-1.5">
                <span className="text-[11px] uppercase tracking-wider text-faint">{tc("account")}</span>
                <Select name="accountId" defaultValue={filters.accountId}>
                  <option value="">{t("allAccounts")}</option>
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.label}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[11px] uppercase tracking-wider text-faint">{tc("from")}</span>
                <Input type="date" name="from" defaultValue={filters.from} className="w-[145px]" />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[11px] uppercase tracking-wider text-faint">{tc("to")}</span>
                <Input type="date" name="to" defaultValue={filters.to} className="w-[145px]" />
              </label>
              <Button type="submit" variant="secondary">
                {tc("apply")}
              </Button>
            </form>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title={t("previewTitle")}
            description={t("previewDescription", { count: 12 })}
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-left text-[11.5px]">
              <thead className="border-b border-line bg-panel2/60 text-[10px] uppercase tracking-wider text-faint">
                <tr>
                  {["id", "date", "description_raw", "vendor", "amount", "category_path", "status", "fingerprint"].map(
                    (column) => (
                      <th key={column} className="whitespace-nowrap px-3 py-2 font-medium">
                        {column}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {preview.map((row) => (
                  <tr key={row.id}>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[10px] text-faint">{row.id}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-muted tnum">{row.date}</td>
                    <td className="max-w-[280px] truncate px-3 py-2 text-ink">{row.description_raw}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-muted">{row.vendor}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right text-ink tnum">{row.amount}</td>
                    <td className="max-w-[260px] truncate px-3 py-2 text-muted">{row.category_path || "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-muted">{row.status}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[10px] text-faint">
                      {row.fingerprint}
                    </td>
                  </tr>
                ))}
                {preview.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-3 py-10 text-center text-[12px] text-faint">
                      {t("noMatches")}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </Card>

        <Card>
          <CardHeader title={t("columnsTitle")} description={t("columnsDescription")} />
          <CardBody>
            <div className="flex flex-wrap gap-1.5">
              {EXPORT_COLUMNS.map((column) => (
                <code key={column} className="rounded border border-line bg-panel2 px-1.5 py-0.5 font-mono text-[11px] text-muted">
                  {column}
                </code>
              ))}
            </div>
          </CardBody>
        </Card>
      </div>
    </>
  );
}
