import { roundUp, scheduleMonths, type MonthAmounts } from "./monthAmounts";
import { minorUnits, sumMoney } from "./money";
import type { RecurrenceRule } from "./recurrence";

const paydaysPerYear = 12;

type SavedSchedule = {
  startDate: string;
  interval: RecurrenceRule["interval"];
  amount: number;
  monthAmounts: MonthAmounts;
};

/** Bills that are not the same every payday, so money has to be kept back for the dearer ones. */
export function isUnevenBill({ interval, monthAmounts }: Pick<SavedSchedule, "interval" | "monthAmounts">): boolean {
  return interval === "bimonthly" || interval === "yearly" || (interval === "monthly" && Object.keys(monthAmounts).length > 0);
}

/** What a schedule comes to in a full year. */
export function yearTotal({ startDate, interval, amount, monthAmounts }: SavedSchedule): number {
  if (interval === "yearly") return amount;
  if (interval === "weekly") return sumMoney(Array.from({ length: 52 }, () => amount));
  if (interval === "payday") return sumMoney(Array.from({ length: paydaysPerYear }, () => amount));
  return sumMoney(scheduleMonths(startDate, interval).map((month) => monthAmounts[month] ?? amount));
}

/** The same amount every payday that adds up to the year, rounded up so it never falls short. */
export function perPayday(yearly: number): number {
  return roundUp((BigInt(yearly) + BigInt(paydaysPerYear) - 1n) / BigInt(paydaysPerYear));
}

export type BillSaving = {
  /** The steady amount to set aside each payday. */
  each: number;
  /** What is still missing from this payday's amount. */
  now: number;
  /** Needed on top for the first bill the envelope can't pay, because it hasn't had time to build up. */
  first: { amount: number; date: string } | null;
  /** The most that is needed on top through the year and when, if later bills need more than the first. */
  most: { amount: number; date: string } | null;
};

/**
 * The next amount to move into the envelope: first what this payday is missing, then all the extra at once,
 * or only the first bill's extra if the budget can't cover it all. Null when it can't cover that either.
 */
export function savingToAdd({ now, first, most }: Omit<BillSaving, "each">, availableToBudget: number): number | null {
  const amounts = now ? [now] : [most?.amount, first?.amount];
  return amounts.find((amount) => amount && amount <= availableToBudget) ?? null;
}

/**
 * Checks a steady amount against the bills ahead. `available` and `budgeted` are the envelope today;
 * `paydays` are the ones after this cycle's.
 */
export function billSaving({ yearly, available, budgeted, bills, paydays }: {
  yearly: number; available: number; budgeted: number;
  bills: readonly { date: string; amount: number }[]; paydays: readonly string[];
}): BillSaving {
  const each = perPayday(yearly);
  const ordered = [...bills].sort((left, right) => left.date.localeCompare(right.date));
  const shortfalls = ordered.map(({ date }, index) => ({
    date,
    amount: sumMoney([
      ...ordered.slice(0, index + 1).map(({ amount }) => amount), -available,
      ...paydays.filter((payday) => payday <= date).map(() => -each),
    ]),
  }));
  const missing = Math.max(0, ...shortfalls.map(({ amount }) => amount));
  const now = Math.min(missing, Math.max(0, sumMoney([each, -budgeted])));
  const beyond = (shortfall?: { date: string; amount: number }) =>
    (shortfall ? { amount: minorUnits(shortfall.amount - now), date: shortfall.date } : null);
  const first = beyond(shortfalls.find(({ amount }) => amount > now));
  const most = first && beyond(shortfalls.find(({ amount }) => amount === missing));
  return { each, now, first, most: most && most.amount > first!.amount ? most : null };
}
