"use client";

import { useEffect, useRef, useState } from "react";
import { History, Loader2 } from "lucide-react";
import { shiftMonth } from "@/domain/cycleEngine";
import { perPayday, yearTotal } from "@/domain/billSaving";
import { formatMoney, formatMoneyInput, sumMoney, tryEvaluateMoneyMagnitude } from "@/domain/money";
import {
  fillMonths, maxPastMonths, percentLimits, scheduleMonths, suggestedPercent, type MonthAmounts, type MonthlyInterval, type PastBill,
} from "@/domain/monthAmounts";
import { dateLocaleTag, fill } from "@/i18n";
import { useLocale } from "@/i18n/client";
import { CustomSelect } from "./custom-select";
import { Field } from "./forms";

/** `note` says which bill a filled box came from. It goes away once the box is edited. */
type Box = { text: string; note?: { from: string; estimated: boolean } };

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
  const text = (amount: number) => formatMoneyInput(Math.abs(amount), symbol, decimals);
  const [boxes, setBoxes] = useState<Record<number, Box>>(() =>
    Object.fromEntries(Object.entries(initial).map(([month, amount]) => [month, { text: text(amount!) }])));
  const [past, setPast] = useState<{ query: string; bills: PastBill[] } | null>(null);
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

  const monthFormat = (options: Intl.DateTimeFormatOptions) => {
    const format = new Intl.DateTimeFormat(dateLocaleTag(locale), { timeZone: "UTC", ...options });
    return (month: string) => format.format(new Date(`${month}-01T00:00:00Z`));
  };
  const name = monthFormat({ month: "long" });
  const shortName = monthFormat({ month: "short", year: "numeric" });
  const fullName = monthFormat({ month: "long", year: "numeric" });

  const apply = (source: PastBill[], month: string, percentText: string, all: boolean) => {
    const value = Number(percentText);
    const valid = percentText !== "" && Number.isInteger(value) && value >= percentLimits.min && value <= percentLimits.max;
    const filled = fillMonths(source, month && valid ? { month, percent: value } : null);
    setBoxes((current) => {
      const next = { ...current };
      // Adjusting the household only touches boxes that still hold a filled amount.
      for (const [number, { amount, from, estimated }] of filled) {
        if (all || next[number]?.note) next[number] = { text: text(amount), note: { from, estimated } };
      }
      return next;
    });
    return filled;
  };

  const load = async () => {
    setLoading(true);
    setFailed(false);
    try {
      const response = await fetch(`/api/past-bills?${query}`, { cache: "no-store" });
      if (!response.ok) throw new Error(`Past bills: ${response.status}`);
      const { bills: found } = (await response.json()) as { bills: PastBill[] };
      if (latestQuery.current !== query) return;
      setPast({ query, bills: found });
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
  const amounts = months.map((month) => tryEvaluateMoneyMagnitude(boxes[month]?.text.trim() || usualAmount, decimals, symbol));
  const year = kind === "payment" && validStart && amounts.every((amount) => amount !== null && amount > 0)
    ? yearTotal({ startDate, interval, amount: 0, monthAmounts: Object.fromEntries(months.map((month, index) => [month, amounts[index]!])) })
    : null;
  const money = (amount: number) => formatMoney(amount, symbol, decimals);

  return (
    <div className="month-amounts" role="group" aria-label={t.forecast.byMonthLabel}>
      <div className="month-amounts-fill">
        <button type="button" className="button secondary" disabled={!categoryId || !validStart || loading} onClick={load}>
          {loading ? <Loader2 size={15} className="spin" aria-hidden="true" /> : <History size={15} aria-hidden="true" />} {t.forecast.fillPastBills}
        </button>
        <small role="status">
          {failed ? t.forecast.pastBillsFailed
            : !categoryId ? t.forecast.pastBillsNeedCategory
              : !bills ? t.forecast.pastBillsHint
                : bills.length ? t.forecast.pastBillsCheck : t.forecast.pastBillsNone}
        </small>
      </div>
      {bills && bills.length > 0 && (
        <div className="form-grid">
          <Field label={t.forecast.householdLabel} hint={t.forecast.householdHint}>
            <CustomSelect ariaLabel={t.forecast.householdLabel} value={changeMonth} options={changeOptions} onChange={chooseChange} />
          </Field>
          {changeMonth && (
            <Field label={fill(t.forecast.householdPercentLabel, { month: shortName(changeMonth) })}
              hint={suggested === null ? t.forecast.householdPercentUnknown : fill(t.forecast.householdPercentHint, { percent: `${suggested > 0 ? "+" : ""}${suggested}%` })}>
              <input type="number" min={percentLimits.min} max={percentLimits.max} step={1} value={percent}
                onChange={(event) => { setPercent(event.target.value); apply(bills, changeMonth, event.target.value, false); }} />
            </Field>
          )}
        </div>
      )}
      <div className="month-amounts-grid">
        {months.map((month) => {
          const box = boxes[month];
          const note = box?.note && fill(box.note.estimated ? t.forecast.monthEstimated : t.forecast.monthActual, { month: shortName(box.note.from) });
          return (
            <Field key={month} label={name(`2026-${String(month).padStart(2, "0")}`)} hint={note}>
              <input name={`monthAmount${month}`} inputMode="decimal" value={box?.text ?? ""} placeholder={t.forecast.usualPlaceholder}
                onChange={(event) => setBoxes({ ...boxes, [month]: { text: event.target.value } })} />
            </Field>
          );
        })}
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
