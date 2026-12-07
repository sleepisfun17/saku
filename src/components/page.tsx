import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { shiftMonth } from "@/domain/cycleEngine";
import { dateLocaleTag, type Locale } from "@/i18n";
import type { ReactNode } from "react";

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return <header className="page-header"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{actions && <div className="header-actions">{actions}</div>}</header>;
}

export function dayLabel(date: string, year = false, locale: Locale = "en") {
  return new Intl.DateTimeFormat(dateLocaleTag(locale), { timeZone: "UTC", month: "short", day: "numeric", ...(year && { year: "numeric" }) })
    .format(new Date(`${date}T00:00:00Z`));
}

export function cycleLabel(startDate: string, endDate: string, locale: Locale = "en") {
  return `${dayLabel(startDate, startDate.slice(0, 4) !== endDate.slice(0, 4), locale)} – ${dayLabel(endDate, true, locale)}`;
}

export function monthLabel(nominalMonth: string, locale: Locale = "en") {
  return new Intl.DateTimeFormat(dateLocaleTag(locale), { timeZone: "UTC", month: "long", year: "numeric" })
    .format(new Date(`${nominalMonth}-01T00:00:00Z`));
}

export function CycleNavigation({ page, cycle, activeMonth, view, period = "cycle", cycleCount, cycleRange, navigation, locale = "en" }: {
  page: string; cycle: { nominalMonth: string; startDate: string; endDate: string }; activeMonth: string; view?: string; period?: "cycle" | "month";
  cycleCount?: string; cycleRange?: string; navigation: { first: string; last: string }; locale?: Locale;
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
  const periodLabel = locale === "id" ? (period === "month" ? "Bulan" : "Siklus") : (period === "month" ? "month" : "cycle");
  const prevTitle = locale === "id" ? `${periodLabel} sebelumnya` : `Previous ${period}`;
  const nextTitle = locale === "id" ? `${periodLabel} berikutnya` : `Next ${period}`;
  const currentTitle = locale === "id" ? `${periodLabel} aktif` : `Current ${period}`;
  return <div className="cycle-nav">
    <div className="cycle-controls">
      {neighbor(-1, prevTitle, <ChevronLeft size={19} />)}
      <span className="cycle-range"><CalendarDays size={16} />{cycleLabel(cycle.startDate, cycle.endDate, locale)}</span>
      {neighbor(1, nextTitle, <ChevronRight size={19} />)}
    </div>
    <Link className={`button ${current ? "subtle" : "secondary"}`} href={href()} aria-current={current ? "date" : undefined}>{currentTitle}</Link>
  </div>;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty-state"><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}
