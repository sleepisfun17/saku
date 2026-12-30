"use client";

import { useState } from "react";
import { m } from "motion/react";
import { useLocale } from "@/i18n/client";
import { CashChart } from "./cash-chart";
import { SPRING_CONTROL } from "./motion";

type Point = { date: string; income: number; spending: number; utang: number; cumulativeSpending: number; pacingTarget: number; budgetTotal: number };

const modes = ["spending", "cumulative", "cashflow"] as const;

export function AnalyticsDailyChart({ data, symbol, decimals }: { data: Point[]; symbol: string; decimals: number }) {
  const { t } = useLocale();
  const [mode, setMode] = useState<(typeof modes)[number]>("spending");
  const labels = {
    spending: t.analytics.spending,
    cumulative: t.analytics.cumulativeView,
    cashflow: t.analytics.cashFlowView,
  };
  return <>
    <div className="analytics-chart-toolbar">
      <p className="muted">{mode === "spending" ? t.analytics.dailySpendingHint : mode === "cumulative" ? t.analytics.cumulativeHint : t.analytics.dailyCashFlowHint}</p>
      <div className="density-toggle" role="group" aria-label={t.analytics.dailyChartView}>
        {modes.map((option) => (
          <button key={option} type="button" className="button" aria-pressed={mode === option} onClick={() => setMode(option)}>
            {mode === option && <m.span layoutId="analytics-daily-pill" className="shared-pill" transition={SPRING_CONTROL} aria-hidden="true" />}
            <span>{labels[option]}</span>
          </button>
        ))}
      </div>
    </div>
    <CashChart data={data} symbol={symbol} decimals={decimals} mode={mode} />
  </>;
}
