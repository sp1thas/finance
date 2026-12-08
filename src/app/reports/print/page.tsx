import type { Metadata } from "next";
import { displayDate } from "@/lib/format";
import { loadReport, parsePeriod } from "@/lib/server/reports";
import { REPORT_COPY, ReportView } from "../report-view";
import { PrintButton } from "./print-button";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Report · Pennyloom" };

/**
 * Rendered without the app chrome (the proxy marks /reports/print as a bare
 * page) and in light print colours (`.print-sheet` in globals.css).
 */
export default async function ReportPrintPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const today = new Date().toISOString().slice(0, 10);
  const report = loadReport(parsePeriod(params, today), today);

  return (
    <div className="print-sheet min-h-screen px-8 py-8">
      <div className="mx-auto max-w-[900px]">
        <header className="mb-6 flex items-start justify-between gap-4">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-faint">Pennyloom report</div>
            <h1 className="text-xl font-semibold text-ink">{report.range.label}</h1>
            <p className="text-[12px] text-muted">
              {displayDate(report.range.from)} to {displayDate(report.range.to)} · generated {displayDate(today)}
            </p>
          </div>
          <PrintButton label={REPORT_COPY.print} />
        </header>
        <ReportView report={report} />
      </div>
    </div>
  );
}
