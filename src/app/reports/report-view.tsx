import { money, percent } from "@/lib/format";
import type { Report } from "@/lib/reports/summary";

/** User-facing strings for reports, kept together for translation. */
export const REPORT_COPY = {
  title: "Reports",
  eyebrow: "Summaries",
  description:
    "Monthly and annual summaries with budget versus actual, from the same figures as Analytics. Internal transfers are never counted.",
  income: "Income",
  spend: "Spend",
  net: "Net",
  consumption: "Consumption",
  consumptionHint: "spend without cash, loans, taxes and transfers to people",
  transfers: "Internal transfers (not counted)",
  uncategorised: "Uncategorised spend",
  byPeriod: { month: "By week", year: "By month" },
  categories: "Spend by category",
  merchants: "Top merchants",
  budget: "Budget versus actual",
  noBudgets: "No budget caps yet. Set monthly caps in Context.",
  budgetMonths: (months: number) => `Caps are monthly amounts times ${months} month${months === 1 ? "" : "s"}.`,
  partial: (to: string) => `In progress: figures run to ${to}.`,
  empty: "No transactions in this period.",
  print: "Print or save as PDF",
} as const;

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

export function ReportView({ report }: { report: Report }) {
  const { analytics, range, budget } = report;
  const totals = analytics.totals;
  const currency = analytics.currency;
  const buckets = analytics.buckets;

  return (
    <div>
      {range.partial ? <p className="mb-4 text-[13px] text-warn">{REPORT_COPY.partial(range.to)}</p> : null}

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          [REPORT_COPY.income, money(totals.incomeCents, currency), null],
          [REPORT_COPY.spend, money(totals.spendCents, currency), null],
          [REPORT_COPY.net, money(totals.netCents, currency), null],
          [REPORT_COPY.consumption, money(report.consumptionCents, currency), REPORT_COPY.consumptionHint],
        ].map(([label, value, hint]) => (
          <div key={label} className="break-inside-avoid rounded-xl border border-line bg-panel px-4 py-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-faint">{label}</div>
            <div className="mt-1 text-xl font-semibold tnum text-ink">{value}</div>
            {hint ? <div className="mt-0.5 text-[11px] text-muted">{hint}</div> : null}
          </div>
        ))}
      </div>

      <p className="mb-6 text-[12px] text-muted">
        {REPORT_COPY.uncategorised}: {money(totals.uncategorizedCents, currency)} · {REPORT_COPY.transfers}:{" "}
        {money(totals.internalTransferCents, currency)} ({totals.internalTransferCount} legs) · {totals.count} transactions
      </p>

      {totals.count === 0 ? <p className="mb-6 text-[13px] text-faint">{REPORT_COPY.empty}</p> : null}

      <Section title={REPORT_COPY.byPeriod[report.period.kind]}>
        <table className="w-full text-[13px]">
          <thead className="text-left text-[11px] uppercase tracking-wider text-faint">
            <tr>
              <th className={cell}>Period</th>
              <th className={`${num}`}>{REPORT_COPY.income}</th>
              <th className={`${num}`}>{REPORT_COPY.spend}</th>
              <th className={`${num}`}>{REPORT_COPY.net}</th>
            </tr>
          </thead>
          <tbody>
            {buckets.map((bucket) => (
              <tr key={bucket.key} className="border-t border-line">
                <td className={`${cell} text-muted`}>{bucket.label}</td>
                <td className={num}>{money(bucket.incomeCents, currency)}</td>
                <td className={num}>{money(bucket.spendCents, currency)}</td>
                <td className={num}>{money(bucket.netCents, currency)}</td>
              </tr>
            ))}
            <tr className="border-t border-line-strong font-semibold">
              <td className={cell}>Total</td>
              <td className={num}>{money(totals.incomeCents, currency)}</td>
              <td className={num}>{money(totals.spendCents, currency)}</td>
              <td className={num}>{money(totals.netCents, currency)}</td>
            </tr>
          </tbody>
        </table>
      </Section>

      <Section title={REPORT_COPY.budget}>
        {budget.lines.length === 0 ? (
          <p className="text-[13px] text-faint">{REPORT_COPY.noBudgets}</p>
        ) : (
          <>
            <table className="w-full text-[13px]">
              <thead className="text-left text-[11px] uppercase tracking-wider text-faint">
                <tr>
                  <th className={cell}>Category</th>
                  <th className={num}>Budget</th>
                  <th className={num}>Actual</th>
                  <th className={num}>Left</th>
                  <th className={num}>Used</th>
                </tr>
              </thead>
              <tbody>
                {budget.lines.map((line) => (
                  <tr key={line.categoryPath} className="border-t border-line">
                    <td className={`${cell} text-ink`}>{line.label}</td>
                    <td className={num}>{money(line.capCents, currency)}</td>
                    <td className={num}>{money(line.spentCents, currency)}</td>
                    <td className={`${num} ${line.over ? "text-danger" : ""}`}>{money(line.remainingCents, currency)}</td>
                    <td className={`${num} ${line.over ? "text-danger" : ""}`}>{percent(line.usedPct)}</td>
                  </tr>
                ))}
                <tr className="border-t border-line-strong font-semibold">
                  <td className={cell}>Total</td>
                  <td className={num}>{money(budget.capCents, currency)}</td>
                  <td className={num}>{money(budget.spentCents, currency)}</td>
                  <td className={num}>{money(budget.capCents - budget.spentCents, currency)}</td>
                  <td className={num}>{percent(budget.capCents > 0 ? budget.spentCents / budget.capCents : null)}</td>
                </tr>
              </tbody>
            </table>
            <p className="mt-2 text-[12px] text-faint">{REPORT_COPY.budgetMonths(budget.months)}</p>
          </>
        )}
      </Section>

      <Section title={REPORT_COPY.categories}>
        <table className="w-full text-[13px]">
          <tbody>
            {analytics.categories.map((slice) => (
              <tr key={slice.key} className="border-t border-line first:border-t-0">
                <td className={`${cell} ${slice.uncategorized ? "text-warn" : "text-ink"}`}>
                  {slice.path ? slice.path.split(":").slice(1).join(" › ") : slice.label}
                </td>
                <td className={`${num} text-muted`}>{slice.count}</td>
                <td className={num}>{money(slice.amountCents, currency)}</td>
                <td className={`${num} text-muted`}>{percent(slice.share)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title={REPORT_COPY.merchants}>
        <table className="w-full text-[13px]">
          <tbody>
            {analytics.merchants.slice(0, 10).map((merchant) => (
              <tr key={merchant.vendor} className="border-t border-line first:border-t-0">
                <td className={`${cell} text-ink`}>{merchant.vendor}</td>
                <td className={`${num} text-muted`}>{merchant.count}</td>
                <td className={num}>{money(merchant.totalCents, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
    </div>
  );
}
