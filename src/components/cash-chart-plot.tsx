"use client";

import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useReducedMotion } from "motion/react";
import { formatMoney } from "@/domain/money";
import { useLocale } from "@/i18n/client";

export type CashChartPlotProps = {
  data: { date: string; income: number; spending: number; utang: number; cumulativeSpending?: number; pacingTarget?: number; budgetTotal?: number }[]; symbol: string; decimals: number;
  mode?: "spending" | "cumulative" | "cashflow"; tickLabels?: Record<string, string>;
};

/** The drawing itself. It pulls in the whole chart library, so only `CashChart` loads it, on demand. */
export default function CashChartPlot({ data, symbol, decimals, mode = "cashflow", tickLabels }: CashChartPlotProps) {
  const { t, formatDate } = useLocale();
  const reduced = useReducedMotion();
  const hasUtang = data.some(({ utang }) => utang !== 0);
  return <ResponsiveContainer>
    <ComposedChart data={data} margin={{ top: 16, right: 16, left: 10, bottom: 12 }}>
      <CartesianGrid stroke="var(--line)" vertical={false} />
      <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: "var(--muted)" }} tickFormatter={(date: string) => tickLabels?.[date] ?? formatDate(date, false)} tickMargin={10} minTickGap={24} />
      <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: "var(--muted)" }} tickMargin={8} width={80} tickFormatter={(value: number) => formatMoney(value, symbol, decimals)} />
      <Tooltip cursor={{ fill: "var(--tint)" }} contentStyle={{ background: "var(--surface)", borderColor: "var(--line)", color: "var(--ink)" }}
        itemStyle={{ color: "var(--ink)" }} formatter={(value) => value != null && typeof value === "number" ? formatMoney(value, symbol, decimals) : ""} />
      {mode !== "spending" && <Legend wrapperStyle={{ paddingTop: 12 }} formatter={(value) => <span className="muted">{value}</span>} />}
      {mode === "cashflow" && <Bar dataKey="income" name={t.analytics.income} fill="var(--chart-income)" radius={[4, 4, 0, 0]} isAnimationActive={!reduced} />}
      {mode !== "cumulative" && <Bar dataKey="spending" name={t.analytics.spending} fill="var(--chart-spending)" radius={[4, 4, 0, 0]} isAnimationActive={!reduced} />}
      {mode === "cashflow" && hasUtang && <Bar dataKey="utang" name={t.analytics.loanFlow} fill="var(--chart-utang)" radius={[4, 4, 0, 0]} isAnimationActive={!reduced} />}
      {mode === "cumulative" && <Line type="monotone" dataKey="cumulativeSpending" name={t.analytics.cumulativeSpending} stroke="var(--chart-spending)" strokeWidth={2.5} dot={false} isAnimationActive={!reduced} />}
      {mode === "cumulative" && <Line type="linear" dataKey="budgetTotal" name={t.analytics.allocatedBudget} stroke="var(--chart-income)" strokeWidth={1.5} dot={false} isAnimationActive={!reduced} />}
      {mode === "cumulative" && <Line type="linear" dataKey="pacingTarget" name={t.analytics.budgetPace} stroke="var(--muted)" strokeWidth={1.5} strokeDasharray="5 4" dot={false} isAnimationActive={!reduced} />}
    </ComposedChart>
  </ResponsiveContainer>;
}
