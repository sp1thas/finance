import type { Metadata } from "next";
import Link from "next/link";
import { Printer } from "lucide-react";
import { ButtonLink, Input, PageHeader } from "@/components/ui/primitives";
import { loadReport, parsePeriod } from "@/lib/server/reports";
import { getFormat, getT } from "@/lib/i18n/server";
import { ReportView, periodTitle } from "./report-view";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT("reports"))("metaTitle") };
}

function shiftMonth(month: string, delta: number): string {
  const [year, index] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, index - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const t = await getT("reports");
  const fmt = await getFormat();
  const today = new Date().toISOString().slice(0, 10);
  const period = parsePeriod(params, today);
  const report = loadReport(period, today);
  const query = period.kind === "month" ? `month=${period.month}` : `year=${period.year}`;
  const previous = period.kind === "month" ? `month=${shiftMonth(period.month, -1)}` : `year=${period.year - 1}`;
  const next = period.kind === "month" ? `month=${shiftMonth(period.month, 1)}` : `year=${period.year + 1}`;
  const link = "text-[13px] text-muted hover:text-ink";

  return (
    <>
      <PageHeader
        eyebrow={t("eyebrow")}
        title={`${t("title")} · ${periodTitle(period, fmt)}`}
        description={t("description")}
        actions={
          <ButtonLink href={`/reports/print?${query}`} target="_blank" variant="secondary" size="sm" className="print:hidden">
            <Printer className="h-4 w-4" /> {t("print")}
          </ButtonLink>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-4 print:hidden">
        <Link className={link} href={`/reports?${previous}`}>
          {t("previous")}
        </Link>
        <Link className={link} href={`/reports?${next}`}>
          {t("next")}
        </Link>
        <form className="flex items-center gap-2" action="/reports">
          <Input type="month" name="month" defaultValue={period.kind === "month" ? period.month : ""} className="w-40" />
          <button className={link} type="submit">
            {t("monthly")}
          </button>
        </form>
        <form className="flex items-center gap-2" action="/reports">
          <Input
            type="number"
            name="year"
            min={1970}
            max={9999}
            defaultValue={period.kind === "year" ? period.year : Number(today.slice(0, 4))}
            className="w-24"
          />
          <button className={link} type="submit">
            {t("annual")}
          </button>
        </form>
      </div>

      <ReportView report={report} />
    </>
  );
}
