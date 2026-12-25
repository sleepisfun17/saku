"use client";

import { useEffect, useId, useRef, useState } from "react";
import { History, Loader2 } from "lucide-react";
import { shiftMonth } from "@/domain/cycleEngine";
import { perPayday, yearTotal } from "@/domain/billSaving";
import { formatMoney, formatMoneyInput, sumMoney, tryEvaluateMoneyMagnitude } from "@/domain/money";
import {
  compareMonths, fillMonths, maxPastMonths, percentLimits, roundingSteps, roundUpTo, scheduleMonths, suggestedPercent, type MonthAmounts, type MonthlyInterval, type PastBill,
} from "@/domain/monthAmounts";
import { dateLocaleTag, fill } from "@/i18n";
import { useLocale } from "@/i18n/client";
import { CustomSelect } from "./custom-select";
import { Field } from "./forms";

/** `exact` is the text before rounding. `filled` is true until a box filled from a past bill is edited. */
type Box = { text: string; exact: string; filled?: boolean };

async function readPastBills(query: string, signal?: AbortSignal): Promise<PastBill[]> {
  const response = await fetch(`/api/past-bills?${query}`, { cache: "no-store", signal });
  if (!response.ok) throw new Error(`Past bills: ${response.status}`);
  return ((await response.json()) as { bills: PastBill[] }).bills;
}

/** One amount per calendar month, for bills like heating that are not the same all year. */
export function MonthAmountFields({ initial, interval, startDate, windowDays, kind, categoryId, usualAmount, today, symbol, decimals, onFilled }: {
  initial: MonthAmounts;
  interval: MonthlyInterval;
  startDate: string;
  windowDays: number;
  kind: string;
  categoryId: string;
  /** The text in the usual amount field. */
  usualAmount: string;
  today: string;
  symbol: string;
  decimals: number;
  /** Gets the average of the filled months, in minor units. */
  onFilled: (average: number) => void;
}) {
  const { t, locale } = useLocale();
  const id = useId();
  const text = (amount: number) => formatMoneyInput(Math.abs(amount), symbol, decimals);
  const [boxes, setBoxes] = useState<Record<number, Box>>(() =>
    Object.fromEntries(Object.entries(initial).map(([month, amount]) => [month, { text: text(amount!), exact: text(amount!) }])));
  const [step, setStep] = useState(0);
  const [past, setPast] = useState<{ query: string; bills: PastBill[] } | null>(null);
  const [filledQuery, setFilledQuery] = useState<string | null>(null);
  const [changeMonth, setChangeMonth] = useState("");
  const [percent, setPercent] = useState("");
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const validStart = /^\d{4}-\d{2}-\d{2}$/.test(startDate);
  const query = new URLSearchParams({ category: categoryId, kind, start: startDate, interval, window: String(windowDays) }).toString();
  const latestQuery = useRef(query);
  useEffect(() => { latestQuery.current = query; }, [query]);
  // Payments read for another category or schedule no longer apply.
  const bills = past?.query === query ? past.bills : null;
  const canRead = Boolean(categoryId) && validStart;
  // Shows what was paid next to the amounts, without changing them.
  useEffect(() => {
    if (!canRead) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      readPastBills(query, controller.signal).then((found) => setPast({ query, bills: found }))
        .catch((error) => { if (!controller.signal.aborted) console.error(error); });
    }, 200);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [canRead, query]);

  const monthFormat = (options: Intl.DateTimeFormatOptions) => {
    const format = new Intl.DateTimeFormat(dateLocaleTag(locale), { timeZone: "UTC", ...options });
    return (month: string) => format.format(new Date(`${month}-01T00:00:00Z`));
  };
  const name = monthFormat({ month: "long" });
  const shortName = monthFormat({ month: "short" });
  const fullName = monthFormat({ month: "long", year: "numeric" });

  const parse = (value: string) => tryEvaluateMoneyMagnitude(value, decimals, symbol);
  const round = (exact: string, to: number) => {
    const amount = to && exact.trim() ? parse(exact) : null;
    return amount ? text(roundUpTo(BigInt(amount), BigInt(to))) : exact;
  };
  const chooseStep = (to: number) => {
    setStep(to);
    setBoxes((current) => Object.fromEntries(Object.entries(current).map(([month, box]) => [month, { ...box, text: round(box.exact, to) }])));
  };

  const apply = (source: PastBill[], month: string, percentText: string, all: boolean) => {
    const value = Number(percentText);
    const valid = percentText !== "" && Number.isInteger(value) && value >= percentLimits.min && value <= percentLimits.max;
    const filled = fillMonths(source, month && valid ? { month, percent: value } : null);
    setBoxes((current) => {
      const next = { ...current };
      // Adjusting the household only touches boxes that still hold a filled amount.
      for (const [number, { amount }] of filled) {
        if (all || next[number]?.filled) next[number] = { text: round(text(amount), step), exact: text(amount), filled: true };
      }
      return next;
    });
    return filled;
  };

  const load = async () => {
    setLoading(true);
    setFailed(false);
    try {
      const found = await readPastBills(query);
      if (latestQuery.current !== query) return;
      setPast({ query, bills: found });
      setFilledQuery(query);
      const filled = apply(found, changeMonth, percent, true);
      if (filled.size) onFilled(Math.round(sumMoney([...filled.values()].map(({ amount }) => amount)) / filled.size));
    } catch (error) {
      console.error(error);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  const chooseChange = (month: string) => {
    if (!bills) return;
    const suggested = month ? suggestedPercent(bills, month) : null;
    const next = month ? String(suggested ?? 0) : "";
    setChangeMonth(month);
    setPercent(next);
    apply(bills, month, next, false);
  };

  const thisMonth = today.slice(0, 7);
  const changeOptions = [{ value: "", label: t.forecast.householdSame },
    ...Array.from({ length: maxPastMonths }, (_, index) => shiftMonth(thisMonth, -index)).map((month) => ({ value: month, label: fullName(month) }))];
  const suggested = bills && changeMonth ? suggestedPercent(bills, changeMonth) : null;

  // What the year comes to with the amounts as typed. A blank month counts as the usual amount.
  const months = scheduleMonths(validStart ? startDate : `${thisMonth}-01`, interval);
  const amounts = months.map((month) => parse(boxes[month]?.text.trim() || usualAmount));
  const year = kind === "payment" && validStart && amounts.every((amount) => amount !== null && amount > 0)
    ? yearTotal({ startDate, interval, amount: 0, monthAmounts: Object.fromEntries(months.map((month, index) => [month, amounts[index]!])) })
    : null;
  const money = (amount: number) => formatMoney(amount, symbol, decimals);

  const compared = bills?.length ? compareMonths(bills) : null;
  const longAmounts = Array.from(compared?.values() ?? []).some(({ before, latest }) => [before, latest].some((bill) => bill && money(bill.amount).length > 9));
  const pastCell = (id: string, bill?: PastBill | null) => (
    <span id={id} className="month-past">{bill ? <>{money(bill.amount)} <small>{bill.month.slice(0, 4)}</small></> : "–"}</span>
  );
  const changeText = (amount: number | null, latest?: PastBill) => {
    if (!amount || !latest) return "–";
    const change = Math.round((amount / latest.amount - 1) * 100);
    return `${change > 0 ? "+" : change < 0 ? "−" : ""}${Math.abs(change)}%`;
  };
  const exactAmounts = months.flatMap((month) => {
    const exact = boxes[month]?.exact.trim();
    return (exact && parse(exact)) || [];
  });

  return (
    <div className="month-amounts" role="group" aria-label={t.forecast.byMonthLabel}>
      <div className="month-amounts-fill">
        <button type="button" className="button secondary" disabled={!canRead || loading} onClick={load}>
          {loading ? <Loader2 size={15} className="spin" aria-hidden="true" /> : <History size={15} aria-hidden="true" />} {t.forecast.fillPastBills}
        </button>
        <small role="status">
          {failed ? t.forecast.pastBillsFailed
            : !categoryId ? t.forecast.pastBillsNeedCategory
              : bills && !bills.length ? t.forecast.pastBillsNone
                : filledQuery === query ? t.forecast.pastBillsCheck : t.forecast.pastBillsHint}
        </small>
      </div>
      {bills && bills.length > 0 && filledQuery === query && (
        <div className="form-grid">
          <Field label={t.forecast.householdLabel} hint={t.forecast.householdHint}>
            <CustomSelect ariaLabel={t.forecast.householdLabel} value={changeMonth} options={changeOptions} onChange={chooseChange} />
          </Field>
          {changeMonth && (
            <Field label={t.forecast.householdPercentLabel}
              hint={suggested === null ? t.forecast.householdPercentUnknown : fill(t.forecast.householdPercentHint, { percent: `${suggested > 0 ? "+" : ""}${suggested}%` })}>
              <input type="number" min={percentLimits.min} max={percentLimits.max} step={1} value={percent}
                onChange={(event) => { setPercent(event.target.value); apply(bills, changeMonth, event.target.value, false); }} />
            </Field>
          )}
        </div>
      )}
      {exactAmounts.length > 0 && (
        <div className="month-round">
          <span id={`${id}-round`}>{t.forecast.roundLabel}</span>
          <div className="segmented-control" role="group" aria-labelledby={`${id}-round`}>
            {[0, ...roundingSteps(exactAmounts)].map((to) => (
              <button key={to} type="button" className={step === to ? "active" : ""} aria-pressed={step === to} onClick={() => chooseStep(to)}>
                {to ? money(to) : t.forecast.roundOff}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className={`month-rows ${compared ? "compared" : ""} ${longAmounts ? "long-amounts" : ""}`}>
        {compared && (
          <div className="month-row month-head" aria-hidden="true">
            <span>{t.forecast.monthColumn}</span><span>{t.forecast.yearBeforeColumn}</span><span>{t.forecast.latestBillColumn}</span>
            <span>{t.forecast.yourAmountColumn}</span><span className="month-change">{t.forecast.changeColumn}</span>
          </div>
        )}
        {months.map((month) => {
          const box = boxes[month];
          const past = compared?.get(month);
          const inputId = `${id}-${month}`;
          const date = `2026-${String(month).padStart(2, "0")}`;
          return (
            <div key={month} className="month-row">
              <label htmlFor={inputId}>{shortName(date)}</label>
              {compared && <>{pastCell(`${inputId}-before`, past?.before)}{pastCell(`${inputId}-latest`, past?.latest)}</>}
              <input id={inputId} aria-label={name(date)} name={`monthAmount${month}`} inputMode="decimal" value={box?.text ?? ""} placeholder={t.forecast.usualPlaceholder}
                aria-describedby={compared ? `${inputId}-before ${inputId}-latest` : undefined}
                onChange={(event) => setBoxes({ ...boxes, [month]: { text: event.target.value, exact: event.target.value } })} />
              {compared && <span className="month-change">{changeText(box?.text.trim() ? parse(box.text) : null, past?.latest)}</span>}
            </div>
          );
        })}
        {compared && <small className="month-change-hint">{t.forecast.changeHint}</small>}
      </div>
      {year !== null && (
        <p className="month-amounts-saving" role="status">
          <strong>{fill(t.forecast.savingEach, { amount: money(perPayday(year)) })}</strong>
          <small>{fill(t.forecast.savingYear, { amount: money(year) })}</small>
        </p>
      )}
    </div>
  );
}
