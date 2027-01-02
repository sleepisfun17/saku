import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { shiftMonth } from "@/domain/cycleEngine";
import { formatDate, formatDateRange, formatMonth, type DateFormat } from "@/domain/dateFormat";
import type { Locale } from "@/i18n";
import { Fragment, type ReactNode } from "react";

export function PageHeader({ title, description, actions, className = "" }: { title: string; description?: string; actions?: ReactNode; className?: string }) {
  return <header className={`page-header ${className}`}><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{actions && <div className="header-actions">{actions}</div>}</header>;
}

export function dayLabel(date: string, year = false, locale: Locale = "en", dateFormat?: DateFormat) {
  return formatDate(date, dateFormat, { withYear: year, locale });
}

export function cycleLabel(startDate: string, endDate: string, locale: Locale = "en", dateFormat?: DateFormat) {
  return formatDateRange(startDate, endDate, dateFormat, locale);
}

/** Lets a name such as Home/Furniture/Living wrap after a slash instead of in the middle of a word. */
export function breakableName(name: string): ReactNode {
  return name.split("/").map((part, index) => index ? <Fragment key={index}>/<wbr />{part}</Fragment> : part);
}

export function monthLabel(nominalMonth: string, locale: Locale = "en", dateFormat?: DateFormat) {
  return formatMonth(nominalMonth, dateFormat, locale);
}

export function CycleNavigation({ page, cycle, activeMonth, view, period = "cycle", cycleCount, cycleRange, navigation, locale = "en", dateFormat }: {
  page: string; cycle: { nominalMonth: string; startDate: string; endDate: string }; activeMonth: string; view?: string; period?: "cycle" | "month";
  cycleCount?: string; cycleRange?: string; navigation: { first: string; last: string }; locale?: Locale; dateFormat?: DateFormat;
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
      <span className="cycle-range"><CalendarDays size={16} />{cycleLabel(cycle.startDate, cycle.endDate, locale, dateFormat)}</span>
      {neighbor(1, nextTitle, <ChevronRight size={19} />)}
    </div>
    <Link className={`button ${current ? "subtle" : "secondary"}`} href={href()} aria-current={current ? "date" : undefined}>{currentTitle}</Link>
  </div>;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty-state"><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}
