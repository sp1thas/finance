"use client";

import { useRouter } from "next/navigation";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useFormat, useT } from "@/lib/i18n/client";

export type CategoryChartRow = {
  key: string;
  label: string;
  amountCents: number;
  share: number;
  count: number;
  href: string;
  color: string;
};

type TooltipPayload = { payload?: CategoryChartRow; value?: number };

function CategoryTooltip({
  active,
  payload,
  currency,
}: {
  active?: boolean;
  payload?: TooltipPayload[];
  currency: string;
}) {
  const t = useT("analytics");
  const fmt = useFormat();
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0].payload;
  if (!row) return null;
  return (
    <div className="rounded-lg border border-line bg-panel/95 px-3 py-2 shadow-2xl shadow-black/60 backdrop-blur">
      <div className="text-[12px] font-medium text-ink">{row.label}</div>
      <div className="mt-1 flex items-center gap-3 text-[11px]">
        <span className="text-ink tnum">{fmt.money(row.amountCents, currency)}</span>
        <span className="text-muted tnum">{fmt.percent(row.share)}</span>
        <span className="text-faint">{t("rows", { count: row.count })}</span>
      </div>
      <div className="mt-1 text-[10px] text-faint">{t("clickToOpen")}</div>
    </div>
  );
}

export function CategoryChart({ rows, currency }: { rows: CategoryChartRow[]; currency: string }) {
  const router = useRouter();
  const data = rows.map((row) => ({ ...row, amount: row.amountCents / 100 }));
  const height = Math.max(120, data.length * 30 + 24);

  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }}>
          <XAxis type="number" hide />
          <YAxis
            type="category"
            dataKey="label"
            width={148}
            tick={{ fill: "var(--color-muted)", fontSize: 11 }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            cursor={{ fill: "color-mix(in srgb, var(--color-ink) 4%, transparent)" }}
            content={(props) => (
              <CategoryTooltip
                active={props.active}
                payload={props.payload as unknown as TooltipPayload[] | undefined}
                currency={currency}
              />
            )}
          />
          <Bar
            dataKey="amount"
            radius={[0, 3, 3, 0]}
            isAnimationActive={false}
            cursor="pointer"
            onClick={(entry) => {
              const row = entry as unknown as { payload?: CategoryChartRow };
              if (row.payload?.href) router.push(row.payload.href);
            }}
          >
            {data.map((row) => (
              <Cell key={row.key} fill={row.color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
