import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { shiftMonth } from "@/domain/cycleEngine";
import type { ReactNode } from "react";

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return <header className="page-header"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{actions && <div className="header-actions">{actions}</div>}</header>;
}

export function dayLabel(date: string, year = false) {
  return new Intl.DateTimeFormat("en", { timeZone: "UTC", month: "short", day: "numeric", ...(year && { year: "numeric" }) })
    .format(new Date(`${date}T00:00:00Z`));
}

export function cycleLabel(startDate: string, endDate: string) {
  return `${dayLabel(startDate, startDate.slice(0, 4) !== endDate.slice(0, 4))} – ${dayLabel(endDate, true)}`;
}

export function monthLabel(nominalMonth: string) {
  return new Intl.DateTimeFormat("en", { timeZone: "UTC", month: "long", year: "numeric" })
    .format(new Date(`${nominalMonth}-01T00:00:00Z`));
}

export function CycleNavigation({ page, cycle, activeMonth, view, period = "cycle", cycleCount, cycleRange, navigation }: {
  page: string; cycle: { nominalMonth: string; startDate: string; endDate: string }; activeMonth: string; view?: string; period?: "cycle" | "month";
  cycleCount?: string; cycleRange?: string; navigation: { first: string; last: string };
}) {
  const href = (month?: string) => {
    const parameters = new URLSearchParams();
    if (month) parameters.set("cycle", month);
    if (view) parameters.set("view", view);
    if (cycleCount) parameters.set("cycles", cycleCount);
    if (cycleRange) parameters.set("range", cycleRange);
    return parameters.size ? `${page}?${parameters}` : page;
  };
  const neighbor = (offset: number, label: string, icon: ReactNode) => {
    const month = shiftMonth(cycle.nominalMonth, offset);
    return month >= navigation.first && month <= navigation.last
      ? <Link className="icon-button" href={href(month)} aria-label={label} title={label}>{icon}</Link>
      : <button type="button" className="icon-button" aria-label={label} disabled>{icon}</button>;
  };
  const current = activeMonth === cycle.nominalMonth;
  return <div className="cycle-nav">
    <div className="cycle-controls">
      {neighbor(-1, `Previous ${period}`, <ChevronLeft size={19} />)}
      <span className="cycle-range"><CalendarDays size={16} />{cycleLabel(cycle.startDate, cycle.endDate)}</span>
      {neighbor(1, `Next ${period}`, <ChevronRight size={19} />)}
    </div>
    <Link className={`button ${current ? "subtle" : "secondary"}`} href={href()} aria-current={current ? "date" : undefined}>Current {period}</Link>
  </div>;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty-state"><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}
