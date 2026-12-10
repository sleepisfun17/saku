import { userError } from "../i18n/errors";

export const weekendRules = ["exact", "previous_friday", "next_monday"] as const;
export type WeekendRule = (typeof weekendRules)[number];
export const holidayRules = ["exact", "previous_business_day", "next_business_day"] as const;
export const holidayCountries = ["manual", "JP", "ID"] as const;
export type HolidayCountry = (typeof holidayCountries)[number];
export type CycleSettings = { paydayDay: number; weekendRule: WeekendRule;
  holidayRule?: (typeof holidayRules)[number]; holidays?: readonly string[]; publicHolidays?: readonly string[] };
export type PayCycle = { nominalMonth: string; startDate: string; endDate: string };

function dateAt(year: number, month: number, day: number): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date;
}

function iso(date: Date): string {
  return date.toISOString().split("T")[0];
}

export function assertDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "0001-01-01") {
    throw userError("errors.cycle.invalidDateFormat");
  }
  const [year, month, day] = value.split("-").map(Number);
  if (iso(dateAt(year, month, day)) !== value) throw userError("errors.cycle.invalidDate", { value });
  return value;
}

export function shiftDate(value: string, days: number): string {
  const [year, month, day] = assertDate(value).split("-").map(Number);
  return iso(dateAt(year, month, day + days));
}

export function shiftMonth(value: string, months: number): string {
  const [year, month] = assertDate(`${value}-01`).split("-").map(Number);
  return iso(dateAt(year, month + months, 1)).slice(0, 7);
}

/** Moves a date by whole months, clamping the day to the end of shorter months (Jan 31 + 1 month = Feb 28). */
export function addMonths(value: string, months: number): string {
  const [year, month, day] = assertDate(value).split("-").map(Number);
  const lastDay = dateAt(year, month + months + 1, 0).getUTCDate();
  return iso(dateAt(year, month + months, Math.min(day, lastDay)));
}

export function localDate(timeZone: string, instant = new Date()): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(instant);
  return ["year", "month", "day"].map((part) => parts.find(({ type }) => type === part)?.value).join("-");
}

export function paydayForMonth(nominalMonth: string, settings: CycleSettings): string {
  const { paydayDay, weekendRule, holidayRule = "exact", holidays = [], publicHolidays = [] } = settings;
  if (!Number.isInteger(paydayDay) || paydayDay < 1 || paydayDay > 31 || !weekendRules.includes(weekendRule)) {
    throw userError("errors.cycle.paydayRule");
  }
  const [year, month] = assertDate(`${nominalMonth}-01`).split("-").map(Number);
  const lastDay = dateAt(year, month + 1, 0).getUTCDate();
  const payday = dateAt(year, month, Math.min(paydayDay, lastDay));
  const weekday = payday.getUTCDay();
  if (weekday === 0 || weekday === 6) {
    const adjustment = weekendRule === "previous_friday" ? (weekday === 0 ? -2 : -1)
      : weekendRule === "next_monday" ? (weekday === 0 ? 1 : 2) : 0;
    payday.setUTCDate(payday.getUTCDate() + adjustment);
  }
  const isHoliday = () => {
    const date = iso(payday);
    return holidays.includes(date) || publicHolidays.includes(date);
  };
  if (holidayRule !== "exact" && isHoliday()) {
    const step = holidayRule === "previous_business_day" ? -1 : 1;
    do { payday.setUTCDate(payday.getUTCDate() + step); }
    while (payday.getUTCDay() === 0 || payday.getUTCDay() === 6 || isHoliday());
  }
  return iso(payday);
}

export function cycleForMonth(nominalMonth: string, settings: CycleSettings): PayCycle {
  const startDate = paydayForMonth(nominalMonth, settings);
  const endDate = shiftDate(paydayForMonth(shiftMonth(nominalMonth, 1), settings), -1);
  if (startDate > endDate) throw userError("errors.cycle.paydaysOverlap");
  return { nominalMonth, startDate, endDate };
}

export function cycleForDate(date: string, settings: CycleSettings): PayCycle {
  const month = assertDate(date).slice(0, 7);
  // A weekend adjustment can move either the current or adjacent month's payday across a month boundary.
  for (const offset of [-2, -1, 0, 1]) {
    const cycle = cycleForMonth(shiftMonth(month, offset), settings);
    if (cycle.startDate <= date && date <= cycle.endDate) return cycle;
  }
  throw userError("errors.cycle.noCycle", { date });
}

export function generateCycles(firstMonth: string, lastMonth: string, settings: CycleSettings): PayCycle[] {
  assertDate(`${firstMonth}-01`);
  assertDate(`${lastMonth}-01`);
  const cycles: PayCycle[] = [];
  for (let month = firstMonth; month <= lastMonth; month = shiftMonth(month, 1)) {
    cycles.push(cycleForMonth(month, settings));
  }
  return cycles;
}
