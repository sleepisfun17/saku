"use client";

import Link from "next/link";
import { m } from "motion/react";
import { EASE_OUT, SPRING_CONTROL, STAGGER_STEP } from "./motion";

export function CategorySpendingList({
  cycleKey,
  groups,
}: {
  cycleKey: string;
  groups: { id: string; name: string; items: {
    id: string; name: string; amount: number; formatted: string; allocation: string;
    available: string; share: string; usedPct: number; href: string; status?: { label: string; kind: "over" | "used" };
  }[] }[];
}) {
  return (
    <div className="category-groups" key={cycleKey}>
      {groups.map((group) => <section className="category-group" key={group.id}>
        <h3>{group.name}</h3>
        <ul className="category-report">
          {group.items.map(({ id, name, amount, formatted, allocation, available, share, usedPct, href, status }, index) => {
            const delay = Math.min(index, 9) * STAGGER_STEP;
            return <m.li key={id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay, ease: EASE_OUT }}>
              <div className="category-report-name"><Link className="text-link" href={href}>{name}</Link>{status && <span className={`category-status ${status.kind === "over" ? "is-over" : "is-used"}`}>{status.label}</span>}</div>
              <strong className="number">{formatted}</strong>
              <div className="category-report-meta"><span>{share}</span><span>{allocation}</span><span>{available}</span></div>
              <span className="category-meter" role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={usedPct} aria-valuetext={`${usedPct}%`}>
                <m.span className="category-meter-fill" aria-hidden="true" style={{ inlineSize: `${usedPct}%`, transformOrigin: "left" }}
                  initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.32, delay: delay + 0.04, ease: EASE_OUT }} />
              </span>
            </m.li>;
          })}
        </ul>
      </section>)}
    </div>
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
