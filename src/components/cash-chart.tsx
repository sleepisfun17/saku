"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useReducedMotion } from "motion/react";
import { formatMoney } from "@/domain/money";
import { useLocale } from "@/i18n/client";

export function CashChart({ data, symbol, decimals, label }: {
  data: { date: string; income: number; spending: number; utang: number }[]; symbol: string; decimals: number; label?: string;
}) {
  const { t, formatDate } = useLocale();
  const reduced = useReducedMotion();
  return <div className="cash-chart" role="group" aria-label={label ?? t.analytics.dailyTitle}>
    <ResponsiveContainer>
      <BarChart data={data} margin={{ top: 16, right: 16, left: 10, bottom: 12 }}>
        <CartesianGrid stroke="var(--line)" vertical={false} />
        <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: "var(--muted)" }} tickFormatter={(date: string) => formatDate(date, false)} tickMargin={10} minTickGap={24} />
        <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: "var(--muted)" }} tickMargin={8} width={80} tickFormatter={(value: number) => formatMoney(value, symbol, decimals)} />
        <Tooltip cursor={{ fill: "var(--tint)" }} contentStyle={{ background: "var(--surface)", borderColor: "var(--line)", color: "var(--ink)" }}
          itemStyle={{ color: "var(--ink)" }} formatter={(value) => value != null && typeof value === "number" ? formatMoney(value, symbol, decimals) : ""} />
        <Legend wrapperStyle={{ paddingTop: 12 }} formatter={(value) => <span className="muted">{value}</span>} />
        <Bar dataKey="income" name={t.analytics.income} fill="var(--chart-income)" radius={[4, 4, 0, 0]} isAnimationActive={!reduced} />
        <Bar dataKey="spending" name={t.analytics.spending} fill="var(--chart-spending)" radius={[4, 4, 0, 0]} isAnimationActive={!reduced} />
        <Bar dataKey="utang" name={t.analytics.loanFlow} fill="var(--chart-utang)" radius={[4, 4, 0, 0]} isAnimationActive={!reduced} />
      </BarChart>
    </ResponsiveContainer>
  </div>;
}
