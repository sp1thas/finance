import { bucketLabel, seriesLabel } from "@/components/charts/labels";
import { getFormat, getT } from "@/lib/i18n/server";
import type { Formatter } from "@/lib/i18n/translate";
import type { Period, Report } from "@/lib/reports/summary";

/** "March 2026" / "Μάρτιος 2026" or "2026": the report's period in the reader's language. */
export function periodTitle(period: Period, fmt: Formatter): string {
  if (period.kind === "year") return String(period.year);
  const [year, month] = period.month.split("-").map(Number);
  return `${fmt.monthName(month, "long")} ${year}`;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-6 break-inside-avoid rounded-xl border border-line bg-panel">
      <h2 className="border-b border-line px-5 py-3 text-sm font-semibold text-ink">{title}</h2>
      <div className="px-5 py-3">{children}</div>
    </section>
  );
}

const cell = "py-1.5 pr-3";
const num = "py-1.5 pr-3 text-right tnum";

export async function ReportView({ report }: { report: Report }) {
  const t = await getT("reports");
  const ta = await getT("analytics");
  const fmt = await getFormat();
  const { analytics, range, budget } = report;
  const totals = analytics.totals;
  const currency = analytics.currency;
  const granularity = report.period.kind === "month" ? "week" : "month";
  const buckets = analytics.buckets;
  const money = (cents: number) => fmt.money(cents, currency);

  return (
    <div>
      {range.partial ? <p className="mb-4 text-[13px] text-warn">{t("partial", { date: fmt.date(range.to) })}</p> : null}

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          [t("income"), money(totals.incomeCents), null],
          [t("spend"), money(totals.spendCents), null],
          [t("net"), money(totals.netCents), null],
          [t("consumption"), money(report.consumptionCents), t("consumptionHint")],
        ].map(([label, value, hint]) => (
          <div key={label} className="break-inside-avoid rounded-xl border border-line bg-panel px-4 py-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-faint">{label}</div>
            <div className="mt-1 text-xl font-semibold tnum text-ink">{value}</div>
            {hint ? <div className="mt-0.5 text-[11px] text-muted">{hint}</div> : null}
          </div>
        ))}
      </div>

      <p className="mb-6 text-[12px] text-muted">
        {t("uncategorised")}: {money(totals.uncategorizedCents)} · {t("transfers")}:{" "}
        {money(totals.internalTransferCents)} ({t("legs", { count: totals.internalTransferCount })}) ·{" "}
        {t("transactions", { count: totals.count })}
      </p>

      {totals.count === 0 ? <p className="mb-6 text-[13px] text-faint">{t("empty")}</p> : null}

      <Section title={report.period.kind === "month" ? t("byPeriod.month") : t("byPeriod.year")}>
        <table className="w-full text-[13px]">
          <thead className="text-left text-[11px] uppercase tracking-wider text-faint">
            <tr>
              <th className={cell}>{t("period")}</th>
              <th className={`${num}`}>{t("income")}</th>
              <th className={`${num}`}>{t("spend")}</th>
              <th className={`${num}`}>{t("net")}</th>
            </tr>
          </thead>
          <tbody>
            {buckets.map((bucket) => (
              <tr key={bucket.key} className="border-t border-line">
                <td className={`${cell} text-muted`}>{bucketLabel(bucket.key, granularity, fmt, ta)}</td>
                <td className={num}>{money(bucket.incomeCents)}</td>
                <td className={num}>{money(bucket.spendCents)}</td>
                <td className={num}>{money(bucket.netCents)}</td>
              </tr>
            ))}
            <tr className="border-t border-line-strong font-semibold">
              <td className={cell}>{t("total")}</td>
              <td className={num}>{money(totals.incomeCents)}</td>
              <td className={num}>{money(totals.spendCents)}</td>
              <td className={num}>{money(totals.netCents)}</td>
            </tr>
          </tbody>
        </table>
      </Section>

      <Section title={t("budget")}>
        {budget.lines.length === 0 ? (
          <p className="text-[13px] text-faint">{t("noBudgets")}</p>
        ) : (
          <>
            <table className="w-full text-[13px]">
              <thead className="text-left text-[11px] uppercase tracking-wider text-faint">
                <tr>
                  <th className={cell}>{t("budgetCategory")}</th>
                  <th className={num}>{t("budgetCap")}</th>
                  <th className={num}>{t("actual")}</th>
                  <th className={num}>{t("left")}</th>
                  <th className={num}>{t("used")}</th>
                </tr>
              </thead>
              <tbody>
                {budget.lines.map((line) => (
                  <tr key={line.categoryPath} className="border-t border-line">
                    <td className={`${cell} text-ink`}>{line.label}</td>
                    <td className={num}>{money(line.capCents)}</td>
                    <td className={num}>{money(line.spentCents)}</td>
                    <td className={`${num} ${line.over ? "text-danger" : ""}`}>{money(line.remainingCents)}</td>
                    <td className={`${num} ${line.over ? "text-danger" : ""}`}>{fmt.percent(line.usedPct)}</td>
                  </tr>
                ))}
                <tr className="border-t border-line-strong font-semibold">
                  <td className={cell}>{t("total")}</td>
                  <td className={num}>{money(budget.capCents)}</td>
                  <td className={num}>{money(budget.spentCents)}</td>
                  <td className={num}>{money(budget.capCents - budget.spentCents)}</td>
                  <td className={num}>{fmt.percent(budget.capCents > 0 ? budget.spentCents / budget.capCents : null)}</td>
                </tr>
              </tbody>
            </table>
            <p className="mt-2 text-[12px] text-faint">{t("budgetMonths", { count: budget.months })}</p>
          </>
        )}
      </Section>

      <Section title={t("categories")}>
        <table className="w-full text-[13px]">
          <tbody>
            {analytics.categories.map((slice) => (
              <tr key={slice.key} className="border-t border-line first:border-t-0">
                <td className={`${cell} ${slice.uncategorized ? "text-warn" : "text-ink"}`}>
                  {slice.path ? slice.path.split(":").slice(1).join(" › ") : seriesLabel(slice.key, slice.label, ta)}
                </td>
                <td className={`${num} text-muted`}>{slice.count}</td>
                <td className={num}>{money(slice.amountCents)}</td>
                <td className={`${num} text-muted`}>{fmt.percent(slice.share)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title={t("merchants")}>
        <table className="w-full text-[13px]">
          <tbody>
            {analytics.merchants.slice(0, 10).map((merchant) => (
              <tr key={merchant.vendor} className="border-t border-line first:border-t-0">
                <td className={`${cell} text-ink`}>{merchant.vendor}</td>
                <td className={`${num} text-muted`}>{merchant.count}</td>
                <td className={num}>{money(merchant.totalCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
    </div>
  );
}
