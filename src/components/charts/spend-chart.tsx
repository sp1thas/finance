"use client";

import { useRouter } from "next/navigation";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useFormat, useT } from "@/lib/i18n/client";
import type { Formatter } from "@/lib/i18n/translate";
import type { Bucket, SeriesKey } from "@/lib/analytics/aggregate";

type TooltipPayload = {
  dataKey?: string | number;
  value?: number;
  color?: string;
  name?: string;
};

function ChartTooltip({
  active,
  payload,
  label,
  series,
  currency,
  bucket,
}: {
  active?: boolean;
  payload?: TooltipPayload[];
  label?: string;
  series: SeriesKey[];
  currency: string;
  bucket?: Bucket;
}) {
  const t = useT("analytics");
  const fmt = useFormat();
  if (!active || !payload || payload.length === 0) return null;
  const total = series.reduce((sum, entry) => {
    const match = payload.find((item) => item.dataKey === entry.key);
    return sum + (match?.value ?? 0);
  }, 0);

  return (
    <div className="min-w-44 rounded-lg border border-line bg-panel/95 px-3 py-2 shadow-2xl shadow-black/60 backdrop-blur">
      <div className="mb-1.5 flex items-baseline justify-between gap-4">
        <span className="text-[11px] uppercase tracking-wider text-faint">{label}</span>
        <span className="text-[12px] font-medium text-ink tnum">{fmt.money(Math.round(total * 100), currency)}</span>
      </div>
      <ul className="space-y-0.5">
        {series
          .map((entry) => ({
            entry,
            value: payload.find((item) => item.dataKey === entry.key)?.value ?? 0,
          }))
          .filter(({ value }) => value > 0)
          .sort((a, b) => b.value - a.value)
          .map(({ entry, value }) => (
            <li key={entry.key} className="flex items-center justify-between gap-4 text-[11px]">
              <span className="flex min-w-0 items-center gap-1.5 text-muted">
                <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: entry.color }} />
                <span className="truncate">{entry.label}</span>
              </span>
              <span className="shrink-0 text-ink tnum">{fmt.money(Math.round(value * 100), currency)}</span>
            </li>
          ))}
      </ul>
      {bucket ? (
        <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-line pt-1.5 text-[11px]">
          <span className="text-faint">{t("income")}</span>
          <span className="text-accent tnum">{fmt.money(bucket.incomeCents, currency)}</span>
        </div>
      ) : null}
    </div>
  );
}

function compact(value: number, fmt: Formatter): string {
  if (Math.abs(value) >= 1000) return `${fmt.number(value / 1000, 1)}k`;
  return fmt.number(Math.round(value));
}

export function SpendChart({
  buckets,
  series,
  currency,
  bucketHrefs,
}: {
  buckets: Bucket[];
  series: SeriesKey[];
  currency: string;
  bucketHrefs: string[];
}) {
  const router = useRouter();
  const fmt = useFormat();
  const data = buckets.map((bucket, index) => {
    const row: Record<string, string | number> = {
      label: bucket.label,
      income: bucket.incomeCents / 100,
      href: bucketHrefs[index] ?? "",
    };
    for (const entry of series) {
      row[entry.key] = (bucket.series[entry.key] ?? 0) / 100;
    }
    return row;
  });

  const byLabel = new Map(buckets.map((bucket) => [bucket.label, bucket]));
  const tickEvery = Math.max(1, Math.ceil(data.length / 12));

  return (
    <div className="h-[320px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--color-line)" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fill: "var(--color-muted)", fontSize: 11 }}
            tickLine={false}
            axisLine={{ stroke: "var(--color-line)" }}
            interval={tickEvery - 1}
            minTickGap={8}
          />
          <YAxis
            yAxisId="spend"
            orientation="left"
            tick={{ fill: "var(--color-muted)", fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            width={48}
            tickFormatter={(tick: number) => compact(tick, fmt)}
          />
          <YAxis
            yAxisId="income"
            orientation="right"
            tick={{ fill: "var(--color-faint)", fontSize: 10 }}
            tickLine={false}
            axisLine={false}
            width={44}
            tickFormatter={(tick: number) => compact(tick, fmt)}
          />
          <Tooltip
            cursor={{ fill: "color-mix(in srgb, var(--color-ink) 4%, transparent)" }}
            content={(props) => (
              <ChartTooltip
                active={props.active}
                payload={props.payload as unknown as TooltipPayload[] | undefined}
                label={props.label as string | undefined}
                series={series}
                currency={currency}
                bucket={byLabel.get(String(props.label))}
              />
            )}
          />
          {series.map((entry, index) => (
            <Bar
              key={entry.key}
              yAxisId="spend"
              dataKey={entry.key}
              stackId="spend"
              fill={entry.color}
              radius={index === series.length - 1 ? [3, 3, 0, 0] : [0, 0, 0, 0]}
              isAnimationActive={false}
              cursor="pointer"
              onClick={(entry) => {
                const row = entry as unknown as { payload?: { href?: string }; href?: string };
                const href = row.payload?.href ?? row.href;
                if (href) router.push(href);
              }}
            />
          ))}
          <Line
            yAxisId="income"
            type="monotone"
            dataKey="income"
            stroke="var(--color-ink)"
            strokeOpacity={0.5}
            strokeWidth={1.25}
            strokeDasharray="4 4"
            dot={false}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
