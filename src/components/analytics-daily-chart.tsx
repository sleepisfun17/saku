"use client";

import { useState } from "react";
import { useLocale } from "@/i18n/client";
import { CashChart } from "./cash-chart";

type Point = { date: string; income: number; spending: number; utang: number; cumulativeSpending: number; pacingTarget: number; budgetTotal: number };

export function AnalyticsDailyChart({ data, symbol, decimals }: { data: Point[]; symbol: string; decimals: number }) {
  const { t } = useLocale();
  const [mode, setMode] = useState<"spending" | "cumulative" | "cashflow">("spending");
  return <>
    <div className="analytics-chart-toolbar">
      <p className="muted">{mode === "spending" ? t.analytics.dailySpendingHint : mode === "cumulative" ? t.analytics.cumulativeHint : t.analytics.dailyCashFlowHint}</p>
      <div className="density-toggle" role="group" aria-label={t.analytics.dailyChartView}>
        <button type="button" className="button" aria-pressed={mode === "spending"} onClick={() => setMode("spending")}>{t.analytics.spending}</button>
        <button type="button" className="button" aria-pressed={mode === "cumulative"} onClick={() => setMode("cumulative")}>{t.analytics.cumulativeView}</button>
        <button type="button" className="button" aria-pressed={mode === "cashflow"} onClick={() => setMode("cashflow")}>{t.analytics.cashFlowView}</button>
      </div>
    </div>
    <CashChart data={data} symbol={symbol} decimals={decimals} mode={mode} />
  </>;
}
