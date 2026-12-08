import type { Metadata } from "next";
import Link from "next/link";
import { CircleAlert, Info } from "lucide-react";
import { Badge, Card, CardBody, CardHeader, PageHeader, Stat } from "@/components/ui/primitives";
import { displayDate, money } from "@/lib/format";
import { eSpendingReport, loadChoices } from "@/lib/server/espending";
import { perWeekNeeded } from "@/lib/tax/espending";
import { COPY, REASON_LABELS, shortfallAlert } from "@/lib/tax/copy";
import { ItemToggle, PersonSettings } from "./controls";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "E-spending · Pennyloom" };

const ROW_LIMIT = 300;

export default async function ESpendingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const thisYear = new Date().getUTCFullYear();
  const requested = typeof params.year === "string" ? Number(params.year) : thisYear;
  const year = Number.isInteger(requested) && requested >= 2020 && requested <= thisYear + 1 ? requested : thisYear;

  const report = eSpendingReport(year);
  const choices = loadChoices();
  const overridden = new Set([...choices.excluded, ...choices.included]);
  const rate = report.params.requiredRateBps / 100;

  return (
    <>
      <PageHeader
        eyebrow={COPY.eyebrow}
        title={`${COPY.title} · ${year}`}
        description={COPY.description}
        actions={
          <div className="flex gap-2 text-[13px]">
            {[thisYear - 1, thisYear].map((option) => (
              <Link
                key={option}
                href={`/e-spending?year=${option}`}
                className={option === year ? "font-semibold text-ink" : "text-muted hover:text-ink"}
              >
                {option}
              </Link>
            ))}
          </div>
        }
      />

      <div className="mb-6 flex items-start gap-2 rounded-xl border border-warn/30 bg-warn-dim px-4 py-3 text-[13px] text-warn">
        <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <p>{COPY.disclaimer}</p>
      </div>

      {report.assumed ? (
        <p className="mb-6 rounded-xl border border-warn/30 px-4 py-3 text-[13px] text-warn">{COPY.assumedYear(year)}</p>
      ) : null}

      {report.people.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-[13px] text-faint">{COPY.noPeople}</p>
      ) : null}

      <div className="space-y-6">
        {report.people.map((person) => {
          const shortfall = person.shortfallCents;
          const perWeek = shortfall !== null ? perWeekNeeded(shortfall, report.time) : null;
          const shown = person.rows.slice(0, ROW_LIMIT);
          return (
            <Card key={person.person}>
              <CardHeader
                title={person.person}
                description={
                  person.exempt
                    ? COPY.exempt
                    : person.requiredCents === null
                      ? COPY.noIncome
                      : `${rate}% of ${money(person.incomeCents ?? 0)}${person.incomeOverridden ? " (taxable income you set)" : " (income from Context)"}, at most ${money(report.params.requiredCapCents)}`
                }
                actions={
                  shortfall === null ? null : shortfall > 0 ? (
                    <Badge tone="warn">{shortfallAlert(shortfall, report.time, year)}</Badge>
                  ) : (
                    <Badge tone="accent">{COPY.onTrack}</Badge>
                  )
                }
              />
              <CardBody className="space-y-5">
                <div className="grid gap-3 sm:grid-cols-4">
                  <Stat label="Required" value={person.requiredCents === null ? "—" : money(person.requiredCents)} />
                  <Stat
                    label="Counted so far"
                    value={money(person.countedCents)}
                    hint={person.healthBonusCents > 0 ? `incl. ${money(person.healthBonusCents)} from doubled health` : undefined}
                    tone="accent"
                  />
                  <Stat
                    label="Short"
                    value={shortfall === null ? "—" : money(shortfall)}
                    hint={perWeek ? `about ${money(perWeek)} a week` : undefined}
                    tone={shortfall ? "warn" : "default"}
                  />
                  <Stat
                    label="Extra tax if unchanged"
                    value={person.surchargeCents === null ? "—" : money(person.surchargeCents)}
                    hint={`${report.params.surchargeBps / 100}% of the shortfall`}
                  />
                </div>

                <PersonSettings
                  person={person.person}
                  taxableIncomeCents={person.incomeOverridden ? person.incomeCents : null}
                  exempt={person.exempt}
                />
                <p className="text-[12px] text-faint">{COPY.incomeHint}</p>

                {person.notCounted.length > 0 ? (
                  <div>
                    <h3 className="mb-2 text-[12px] font-medium uppercase tracking-wider text-faint">Not counted</h3>
                    <ul className="space-y-1 text-[13px] text-muted">
                      {person.notCounted.map((entry) => (
                        <li key={entry.reason} className="flex justify-between gap-4">
                          <span>
                            {REASON_LABELS[entry.reason]} · {entry.count}
                          </span>
                          <span className="tnum">{money(entry.cents)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <details>
                  <summary className="cursor-pointer text-[13px] text-muted hover:text-ink">
                    What was counted ({person.rows.length} transactions)
                  </summary>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-[13px]">
                      <thead className="text-left text-[11px] uppercase tracking-wider text-faint">
                        <tr>
                          <th className="py-1.5 pr-3">Date</th>
                          <th className="py-1.5 pr-3">Description</th>
                          <th className="py-1.5 pr-3">Category</th>
                          <th className="py-1.5 pr-3">Account</th>
                          <th className="py-1.5 pr-3 text-right">Amount</th>
                          <th className="py-1.5 pr-3 text-right">Counts as</th>
                          <th className="py-1.5 pr-3">Why</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {shown.map((row) => (
                          <tr key={row.id} className="border-t border-line align-top">
                            <td className="py-1.5 pr-3 whitespace-nowrap text-muted">{displayDate(row.postedAt)}</td>
                            <td className="py-1.5 pr-3 text-ink">{row.description}</td>
                            <td className="py-1.5 pr-3 text-muted">{row.categoryPath?.split(":").slice(1).join(" › ") ?? "—"}</td>
                            <td className="py-1.5 pr-3 text-muted">{row.accountType}</td>
                            <td className="py-1.5 pr-3 text-right tnum">{money(-row.amountCents, row.currency)}</td>
                            <td className="py-1.5 pr-3 text-right tnum">{row.counted ? money(row.contributionCents) : "—"}</td>
                            <td className="py-1.5 pr-3 text-muted">{REASON_LABELS[row.reason]}</td>
                            <td className="py-1.5 text-right">
                              <ItemToggle transactionId={row.id} counted={row.counted} overridden={overridden.has(row.id)} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {person.rows.length > shown.length ? (
                      <p className="mt-2 text-[12px] text-faint">
                        Showing the latest {shown.length}. The totals above include all {person.rows.length}.
                      </p>
                    ) : null}
                  </div>
                </details>
              </CardBody>
            </Card>
          );
        })}
      </div>

      {report.jointShortfallCents !== null ? (
        <p className="mt-6 text-[13px] text-muted">
          {COPY.jointNote} Combined: {report.jointShortfallCents > 0 ? `${money(report.jointShortfallCents)} short.` : "requirement met."}
        </p>
      ) : null}

      <Card className="mt-6">
        <CardHeader title="How this is worked out" />
        <CardBody className="space-y-3 text-[13px] leading-relaxed text-muted">
          <p>
            Counted: categorised outflows on imported statements (cards, transfers, direct debits), minus refunds.
            Not counted: internal transfers ({report.internalTransferCount} legs this year), cash withdrawals, taxes,
            loan principal, rent and vehicle purchases. Outpatient medical, dental and paramedical services count
            twice{report.params.healthDoubleCount ? "" : " (not this year)"}.
          </p>
          <div className="flex items-start gap-2">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
            <ul className="list-disc space-y-1 pl-4">
              {COPY.uncertain.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
          <p>
            Parameters for {year} last checked {displayDate(report.params.reviewedOn)}. Sources:{" "}
            {report.params.sources.map((source, index) => (
              <span key={source.url}>
                {index > 0 ? "; " : ""}
                <a className="underline hover:text-ink" href={source.url} target="_blank" rel="noreferrer noopener">
                  {source.label}
                </a>
              </span>
            ))}
            .
          </p>
        </CardBody>
      </Card>
    </>
  );
}
