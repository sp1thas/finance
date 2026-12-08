import type { Metadata } from "next";
import Link from "next/link";
import { CircleAlert, Info } from "lucide-react";
import { Badge, Card, CardBody, CardHeader, PageHeader, Stat } from "@/components/ui/primitives";
import { eSpendingReport, loadChoices } from "@/lib/server/espending";
import { perWeekNeeded } from "@/lib/tax/espending";
import { shortfallAlert } from "@/lib/tax/copy";
import type { Reason } from "@/lib/tax/espending";
import { getFormat, getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n/translate";
import { ItemToggle, PersonSettings } from "./controls";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("espending");
  return { title: t("metaTitle") };
}

const reasonKey = (reason: Reason) => `reason.${reason}` as MessageKey<"espending">;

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
  const t = await getT("espending");
  const fmt = await getFormat();
  const money = fmt.money;

  return (
    <>
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("titleWithYear", { year })}
        description={t("description")}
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
        <p>{t("disclaimer")}</p>
      </div>

      {report.assumed ? (
        <p className="mb-6 rounded-xl border border-warn/30 px-4 py-3 text-[13px] text-warn">{t("assumedYear", { year })}</p>
      ) : null}

      {report.people.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-[13px] text-faint">{t("noPeople")}</p>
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
                    ? t("exempt")
                    : person.requiredCents === null
                      ? t("noIncome")
                      : t(person.incomeOverridden ? "requirementFromOverride" : "requirementFromContext", {
                          rate: fmt.number(rate),
                          income: money(person.incomeCents ?? 0),
                          cap: money(report.params.requiredCapCents),
                        })
                }
                actions={
                  shortfall === null ? null : shortfall > 0 ? (
                    <Badge tone="warn">{shortfallAlert(shortfall, report.time, year, "EUR", fmt.locale)}</Badge>
                  ) : (
                    <Badge tone="accent">{t("onTrack")}</Badge>
                  )
                }
              />
              <CardBody className="space-y-5">
                <div className="grid gap-3 sm:grid-cols-4">
                  <Stat label={t("statRequired")} value={person.requiredCents === null ? "—" : money(person.requiredCents)} />
                  <Stat
                    label={t("statCounted")}
                    value={money(person.countedCents)}
                    hint={person.healthBonusCents > 0 ? t("statCountedHint", { amount: money(person.healthBonusCents) }) : undefined}
                    tone="accent"
                  />
                  <Stat
                    label={t("statShort")}
                    value={shortfall === null ? "—" : money(shortfall)}
                    hint={perWeek ? t("statShortHint", { amount: money(perWeek) }) : undefined}
                    tone={shortfall ? "warn" : "default"}
                  />
                  <Stat
                    label={t("statSurcharge")}
                    value={person.surchargeCents === null ? "—" : money(person.surchargeCents)}
                    hint={t("statSurchargeHint", { rate: fmt.number(report.params.surchargeBps / 100) })}
                  />
                </div>

                <PersonSettings
                  person={person.person}
                  taxableIncomeCents={person.incomeOverridden ? person.incomeCents : null}
                  exempt={person.exempt}
                />
                <p className="text-[12px] text-faint">{t("incomeHint")}</p>

                {person.notCounted.length > 0 ? (
                  <div>
                    <h3 className="mb-2 text-[12px] font-medium uppercase tracking-wider text-faint">{t("notCounted")}</h3>
                    <ul className="space-y-1 text-[13px] text-muted">
                      {person.notCounted.map((entry) => (
                        <li key={entry.reason} className="flex justify-between gap-4">
                          <span>
                            {t(reasonKey(entry.reason))} · {entry.count}
                          </span>
                          <span className="tnum">{money(entry.cents)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <details>
                  <summary className="cursor-pointer text-[13px] text-muted hover:text-ink">
                    {t("whatWasCounted", { count: person.rows.length })}
                  </summary>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-[13px]">
                      <thead className="text-left text-[11px] uppercase tracking-wider text-faint">
                        <tr>
                          <th className="py-1.5 pr-3">{t("colDate")}</th>
                          <th className="py-1.5 pr-3">{t("colDescription")}</th>
                          <th className="py-1.5 pr-3">{t("colCategory")}</th>
                          <th className="py-1.5 pr-3">{t("colAccount")}</th>
                          <th className="py-1.5 pr-3 text-right">{t("colAmount")}</th>
                          <th className="py-1.5 pr-3 text-right">{t("colCountsAs")}</th>
                          <th className="py-1.5 pr-3">{t("colWhy")}</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {shown.map((row) => (
                          <tr key={row.id} className="border-t border-line align-top">
                            <td className="py-1.5 pr-3 whitespace-nowrap text-muted">{fmt.date(row.postedAt)}</td>
                            <td className="py-1.5 pr-3 text-ink">{row.description}</td>
                            <td className="py-1.5 pr-3 text-muted">{row.categoryPath?.split(":").slice(1).join(" › ") ?? "—"}</td>
                            <td className="py-1.5 pr-3 text-muted">{row.accountType}</td>
                            <td className="py-1.5 pr-3 text-right tnum">{money(-row.amountCents, row.currency)}</td>
                            <td className="py-1.5 pr-3 text-right tnum">{row.counted ? money(row.contributionCents) : "—"}</td>
                            <td className="py-1.5 pr-3 text-muted">{t(reasonKey(row.reason))}</td>
                            <td className="py-1.5 text-right">
                              <ItemToggle transactionId={row.id} counted={row.counted} overridden={overridden.has(row.id)} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {person.rows.length > shown.length ? (
                      <p className="mt-2 text-[12px] text-faint">
                        {t("showingLatest", { shown: shown.length, total: person.rows.length })}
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
          {t("jointNote")}{" "}
          {report.jointShortfallCents > 0
            ? t("jointShort", { amount: money(report.jointShortfallCents) })
            : t("jointMet")}
        </p>
      ) : null}

      <Card className="mt-6">
        <CardHeader title={t("howTitle")} />
        <CardBody className="space-y-3 text-[13px] leading-relaxed text-muted">
          <p>
            {t(report.params.healthDoubleCount ? "howCounted" : "howCountedNoDouble", {
              count: report.internalTransferCount,
            })}
          </p>
          <div className="flex items-start gap-2">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
            <ul className="list-disc space-y-1 pl-4">
              {(["uncertain1", "uncertain2", "uncertain3", "uncertain4"] as const).map((key) => (
                <li key={key}>{t(key)}</li>
              ))}
            </ul>
          </div>
          <p>
            {t.rich("parametersChecked", {
              year,
              date: fmt.date(report.params.reviewedOn),
              sources: report.params.sources.map((source, index) => (
                <span key={source.url}>
                  {index > 0 ? "; " : ""}
                  <a className="underline hover:text-ink" href={source.url} target="_blank" rel="noreferrer noopener">
                    {source.label}
                  </a>
                  {source.note ? ` (${t(`source.${source.note}`)})` : ""}
                </span>
              )),
            })}
          </p>
        </CardBody>
      </Card>
    </>
  );
}
