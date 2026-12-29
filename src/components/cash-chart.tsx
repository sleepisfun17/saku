"use client";

import { startTransition, useEffect, useRef, useState, type ComponentType } from "react";
import { useLocale } from "@/i18n/client";
import type { CashChartPlotProps } from "./cash-chart-plot";

/**
 * Holds the chart's space and draws it after the rest of the page, once it is about to scroll into view:
 * the chart library is the heaviest thing in the app.
 */
export function CashChart({ label, ...plot }: CashChartPlotProps & { label?: string }) {
  const { t } = useLocale();
  const frame = useRef<HTMLDivElement>(null);
  const [Plot, setPlot] = useState<ComponentType<CashChartPlotProps> | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (Plot || failed) return;
    let left = false;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      observer.disconnect();
      import("./cash-chart-plot")
        .then(({ default: loaded }) => { if (!left) startTransition(() => setPlot(() => loaded)); })
        .catch(() => { if (!left) setFailed(true); });
    }, { rootMargin: "300px" });
    observer.observe(frame.current!);
    return () => { left = true; observer.disconnect(); };
  }, [Plot, failed]);

  return <div ref={frame} className="cash-chart" role="group" aria-label={label ?? t.analytics.dailyTitle}>
    {Plot ? <Plot {...plot} /> : failed
      ? <div className="cash-chart-note" role="alert">
        <p>{t.common.chartFailed}</p>
        <button type="button" className="button secondary" onClick={() => setFailed(false)}>{t.common.tryAgain}</button>
      </div>
      : <p className="cash-chart-note loading">{t.common.loadingChart}</p>}
  </div>;
}
