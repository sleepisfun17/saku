"use client";

import { useCallback, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Banknote, Check, ChevronLeft, ChevronRight, Pencil } from "lucide-react";
import type { billsWorkspace } from "@/db/bills";
import { monthBills, monthGrid, sortBills, type Bill } from "@/domain/bills";
import type { BrandLogo } from "@/domain/brandLogos";
import { shiftMonth } from "@/domain/cycleEngine";
import { formatMoney } from "@/domain/money";
import { dateLocaleTag, fill } from "@/i18n";
import { useLocale } from "@/i18n/client";
import { CashPlanControl, RecordPlanBody, RecurringCashControl, ResolveRecurringBody } from "./forecast-controls";
import { FormModal } from "./forms";
import { MonthFlip, type Flip } from "./month-flip";
import { RollingMoney } from "./motion";

const TONES = 8;

type Workspace = Pick<ReturnType<typeof billsWorkspace>,
  "bills" | "plans" | "schedules" | "linkable" | "paydays" | "today" | "firstMonth" | "lastMonth" | "categoryList">;

function BillIcon({ bill, logos }: { bill: Bill; logos: Record<string, BrandLogo> }) {
  const logo = logos[bill.title];
  if (logo) {
    return <span className="bill-icon" style={{ background: logo.background, color: logo.foreground }} aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="currentColor"><path d={logo.path} /></svg>
    </span>;
  }
  const letters = Array.from(bill.title.trim());
  const tone = letters.reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)!) % 9973, 0) % TONES;
  return <span className={`bill-icon bill-tone-${tone + 1}`} aria-hidden="true">{letters[0]?.toUpperCase()}</span>;
}

export function Bills({ bills, plans, schedules, linkable, paydays, today, firstMonth, lastMonth, categoryList, logos, symbol, decimals }: Workspace & {
  logos: Record<string, BrandLogo>;
  symbol: string;
  decimals: number;
}) {
  const { t, locale, formatDate } = useLocale();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [day, setDay] = useState<string | null>(null);
  const [order, setOrder] = useState<"date" | "amount">("date");
  const [flip, setFlip] = useState<Flip | null>(null);
  const press = useRef<{ x: number; y: number } | null>(null);
  const endFlip = useCallback(() => setFlip(null), []);

  const names = useMemo(() => {
    const tag = dateLocaleTag(locale);
    const formatter = (options: Intl.DateTimeFormatOptions) => {
      const format = new Intl.DateTimeFormat(tag, { timeZone: "UTC", ...options });
      return (date: string) => format.format(new Date(`${date}T00:00:00Z`));
    };
    return { month: formatter({ month: "long" }), weekday: formatter({ weekday: "short" }), full: formatter({ weekday: "long", day: "numeric", month: "long" }) };
  }, [locale]);
  const byDay = useMemo(() => {
    const map = new Map<string, Bill[]>();
    for (const bill of bills) map.set(bill.dueDate, [...(map.get(bill.dueDate) ?? []), bill]);
    return map;
  }, [bills]);
  const summary = useMemo(() => monthBills(bills, month, today, paydays), [bills, month, today, paydays]);
  const severalAccounts = new Set(bills.map(({ accountId }) => accountId)).size > 1;
  const shown = day ? byDay.get(day) ?? [] : sortBills(summary.list, order);
  const monthName = (value: string) => names.month(`${value}-01`);
  const shortDate = (date: string) => formatDate(date, date.slice(0, 4) !== today.slice(0, 4));
  const dateLabel = (date: string) => (date === today ? t.common.today : `${names.weekday(date)}, ${shortDate(date)}`);
  const money = (amount: number) => formatMoney(amount, symbol, decimals);
  const canGo = (offset: number) => (offset < 0 ? month > firstMonth : month < lastMonth);

  const go = (offset: 1 | -1) => {
    if (!canGo(offset)) return;
    const to = shiftMonth(month, offset);
    setFlip((current) => ({ id: (current?.id ?? Date.now()) + 1, from: month, to }));
    setMonth(to);
    setDay(null);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    go(event.key === "ArrowRight" ? 1 : -1);
  };
  const onPointerUp = (event: PointerEvent) => {
    if (!press.current) return;
    const x = event.clientX - press.current.x;
    const y = event.clientY - press.current.y;
    press.current = null;
    if (Math.abs(x) > 45 && Math.abs(x) > 1.5 * Math.abs(y)) go(x < 0 ? 1 : -1);
  };

  const renderPage = (value: string, turning: boolean) => (
    <div className="month-page">
      <div className="month-title">
        <h2>{monthName(value)} <span>{value.slice(0, 4)}</span></h2>
        {turning && <span className="month-arrows"><ChevronLeft size={19} /><ChevronRight size={19} /></span>}
      </div>
      <div className="month-days">
        {monthGrid(value).map((date, index) => {
          const items = date.startsWith(value) ? byDay.get(date) ?? [] : [];
          const number = Number(date.slice(8));
          const isPayday = date.startsWith(value) && paydays.includes(date);
          const className = ["month-day", !date.startsWith(value) && "outside", date === today && "today",
            isPayday && "payday", date === day && "selected"].filter(Boolean).join(" ");
          const heading = index < 7 && <div key={`heading-${index}`} className="month-weekday" style={{ gridColumn: index + 1 }}>{names.weekday(date)}</div>;
          if (!items.length) {
            return [heading, isPayday ? (
              <div key={date} className={className} title={t.bills.payday} aria-label={`${names.full(date)} (${t.bills.payday})`}>
                <span className="month-payday-tile" aria-hidden="true"><Banknote size={16} strokeWidth={2} /></span>
                <span className="month-tag payday">{number}</span>
              </div>
            ) : (
              <div key={date} className={className}><span className="month-number">{number}</span></div>
            )];
          }
          const waiting = items.filter(({ status }) => status === "open" || status === "overdue");
          const overdue = items.some(({ status }) => status === "overdue");
          const state = overdue ? t.forecast.overdue : waiting.length ? "" : t.bills.done;
          const notes = [state, isPayday ? t.bills.payday : ""].filter(Boolean).join(", ");
          return [heading, (
            <button key={date} type="button" className={className} aria-pressed={date === day}
              aria-label={`${names.full(date)}: ${items.map(({ title }) => title).join(", ")}${notes && ` (${notes})`}`}
              onClick={() => setDay(date === day ? null : date)}>
              <span className={waiting.length ? undefined : "settled"}><BillIcon bill={waiting[0] ?? items[0]!} logos={logos} /></span>
              {isPayday && <span className="month-payday-badge" aria-hidden="true"><Banknote size={10} strokeWidth={2.4} /></span>}
              {items.length > 1 && <span className="month-more">+{items.length - 1}</span>}
              <span className={`month-tag ${overdue ? "overdue" : waiting.length ? "" : "done"}`}>
                {!waiting.length && <Check size={10} strokeWidth={3.5} />}{number}{overdue && "!"}
              </span>
            </button>
          )];
        })}
      </div>
    </div>
  );

  const renderBill = (bill: Bill) => {
    const unpaid = bill.status === "open" || bill.status === "overdue";
    const plan = plans.find(({ id }) => bill.source === "plan" && id === bill.id);
    const schedule = schedules.find(({ id }) => bill.source === "recurring" && id === bill.id);
    const editor = { accountId: bill.accountId, today, symbol, decimals, categories: categoryList, className: "bill-name" };
    const name = <><strong>{bill.title}</strong> <Pencil size={12} aria-hidden="true" /></>;
    const repeats = schedule ? t.forecast[schedule.interval] : t.bills.oneOff;
    const when = bill.status === "overdue"
      ? fill(t.bills.overdueSince, { date: shortDate(bill.dueDateEnd ?? bill.dueDate) })
      : `${dateLabel(bill.dueDate)}${bill.dueDateEnd ? ` – ${formatDate(bill.dueDateEnd, false)}` : ""}`;
    const record = { today, symbol, decimals, linkableTransactions: linkable[bill.accountId] ?? [] };
    return (
      <li key={bill.key} className={`bill ${bill.status}`}>
        <BillIcon bill={bill} logos={logos} />
        <div className="bill-text">
          {schedule ? <RecurringCashControl {...editor} schedule={schedule} trigger={name} />
            : plan ? <CashPlanControl {...editor} plan={plan} trigger={name} />
              : <strong>{bill.title}</strong>}
          <small><span className="bill-when">{when}</span>{` · ${bill.status === "skipped" ? t.bills.skipped : repeats}`}{severalAccounts && ` · ${bill.accountName}`}</small>
        </div>
        <span className="number bill-amount">{money(bill.amount)}</span>
        {unpaid ? (
          <FormModal className="bill-pay" title={bill.title} trigger={<Check size={17} strokeWidth={2.6} />}
            aria-label={`${t.forecast.linkAsPaidBtn}: ${bill.title}`}>
            {(close) => (plan
              ? <RecordPlanBody {...record} plan={plan} money={money(bill.amount)} close={close} />
              : <ResolveRecurringBody {...record} close={close}
                occurrence={{ scheduleId: bill.id, dueDate: bill.dueDate, title: bill.title, amount: -bill.amount }} />)}
          </FormModal>
        ) : bill.status === "paid"
          ? <span className="bill-pay paid" role="img" aria-label={t.bills.paid}><Check size={17} strokeWidth={2.6} /></span>
          : <span />}
      </li>
    );
  };

  const caption = fill({ past: t.bills.paidIn, current: t.bills.remaining, future: t.bills.dueIn }[summary.period], { month: monthName(month) });
  const listTitle = day ? dateLabel(day) : summary.period === "past" ? monthName(month) : t.bills.upcoming;
  return (
    <div className="bills">
      <div className="bills-total" aria-live="polite">
        <RollingMoney amount={summary.total} symbol={symbol} decimals={decimals} />
        <p>{caption}</p>
        <p className="bills-payday">{summary.payday && fill(summary.beforePayday ? t.bills.beforePayday : t.bills.nothingBeforePayday,
          { amount: money(summary.beforePayday), date: dateLabel(summary.payday) })}</p>
      </div>
      <div className="bills-columns">
        <div>
          <div className="month-calendar" role="group" aria-label={t.bills.calendar} tabIndex={0} onKeyDown={onKeyDown}
            onPointerDown={(event) => { press.current = { x: event.clientX, y: event.clientY }; }}
            onPointerUp={onPointerUp} onPointerCancel={() => { press.current = null; }}>
            <MonthFlip month={month} flip={flip} onEnd={endFlip} renderPage={renderPage} />
            <div className="month-rings" aria-hidden="true">{Array.from({ length: 11 }, (_, index) => <i key={index} />)}</div>
            <div className="month-arrows">
              <button type="button" aria-label={t.bills.previousMonth} aria-disabled={!canGo(-1)} onClick={() => go(-1)}><ChevronLeft size={19} /></button>
              <button type="button" aria-label={t.bills.nextMonth} aria-disabled={!canGo(1)} onClick={() => go(1)}><ChevronRight size={19} /></button>
            </div>
          </div>
          <p className="bills-legend">
            <span><span className="legend-payday" aria-hidden="true"><Banknote size={12} strokeWidth={2.2} /></span> {t.bills.payday}</span>
            <span><b className="legend-today" aria-hidden="true">{Number(today.slice(8))}</b> {t.common.today}</span>
            <span><Check size={12} strokeWidth={3} aria-hidden="true" /> {t.bills.paid}</span>
            <span><b className="overdue" aria-hidden="true">!</b> {t.forecast.overdue}</span>
          </p>
        </div>
        <section className="bills-list" aria-label={listTitle}>
          <header>
            <h2>{listTitle}</h2>
            {day ? <button type="button" className="button secondary" onClick={() => setDay(null)}>{t.bills.showAll}</button>
              : shown.length > 1 && <button type="button" className="button secondary" onClick={() => setOrder(order === "date" ? "amount" : "date")}>
                {order === "date" ? t.bills.byDate : t.bills.byAmount}
              </button>}
          </header>
          {shown.length ? <ul>{shown.map(renderBill)}</ul>
            : <p className="bills-empty">{summary.period === "current" ? t.bills.allPaid : t.bills.none}</p>}
        </section>
      </div>
    </div>
  );
}
