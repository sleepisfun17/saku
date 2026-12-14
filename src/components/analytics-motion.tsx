"use client";

import Link from "next/link";
import { m } from "motion/react";
import { EASE_OUT, SPRING_CONTROL, STAGGER_STEP } from "./motion";

export function CategorySpendingList({
  cycleKey,
  items,
  highestSpending,
}: {
  cycleKey: string;
  items: { id: string; name: string; amount: number; formatted: string }[];
  highestSpending: number;
}) {
  return (
    <ul className="category-report" key={cycleKey}>
      {items.map(({ id, name, amount, formatted }, index) => {
        const delay = Math.min(index, 9) * STAGGER_STEP;
        const pct = highestSpending > 0 ? (amount / highestSpending) * 100 : 0;
        return (
          <m.li
            key={id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, delay, ease: EASE_OUT }}
          >
            <span>{name}</span>
            <strong className="number">{formatted}</strong>
            <span
              className="category-meter"
              role="meter"
              aria-label={name}
              aria-valuemin={0}
              aria-valuemax={highestSpending}
              aria-valuenow={amount}
              aria-valuetext={formatted}
            >
              <m.span
                className="category-meter-fill"
                aria-hidden="true"
                style={{ inlineSize: `${pct}%`, transformOrigin: "left" }}
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 0.32, delay: delay + 0.04, ease: EASE_OUT }}
              />
            </span>
          </m.li>
        );
      })}
    </ul>
  );
}

export function AnalyticsPeriodSwitch({
  label,
  nominalMonth,
  periods,
  unit,
}: {
  label: string;
  nominalMonth: string;
  periods: string;
  unit: string;
}) {
  return (
    <nav aria-label={label} className="budget-view-switch">
      {[3, 6, 12].map((count) => {
        const active = periods === String(count);
        return (
          <Link
            key={count}
            className="button"
            aria-current={active ? "page" : undefined}
            href={`/analytics?cycle=${nominalMonth}&view=${count}`}
          >
            {active && <m.span layoutId="analytics-period-pill" className="shared-pill" transition={SPRING_CONTROL} aria-hidden="true" />}
            <span>
              {count} {unit}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
