import type { Metadata } from "next";
import { getFormat, getT } from "@/lib/i18n/server";
import { loadReport, parsePeriod } from "@/lib/server/reports";
import { ReportView, periodTitle } from "../report-view";
import { PrintButton } from "./print-button";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT("reports"))("printMetaTitle") };
}

/**
 * Rendered without the app chrome (the proxy marks /reports/print as a bare
 * page) and in light print colours (`.print-sheet` in globals.css), whatever
 * the chosen theme.
 */
export default async function ReportPrintPage({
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

  return (
    <div className="print-sheet min-h-screen px-8 py-8">
      <div className="mx-auto max-w-[900px]">
        <header className="mb-6 flex items-start justify-between gap-4">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-faint">{t("printEyebrow")}</div>
            <h1 className="text-xl font-semibold text-ink">{periodTitle(period, fmt)}</h1>
            <p className="text-[12px] text-muted">
              {t("printRange", {
                from: fmt.date(report.range.from),
                to: fmt.date(report.range.to),
                today: fmt.date(today),
              })}
            </p>
          </div>
          <PrintButton label={t("print")} />
        </header>
        <ReportView report={report} />
      </div>
    </div>
  );
}
