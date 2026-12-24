import { shiftDate, shiftMonth } from "./cycleEngine";
import { minorUnits, sumMoney } from "./money";
import { recurrenceOccurrences } from "./recurrence";

/** Repeats that can have a different amount in each month of the year. */
export const monthlyIntervals = ["monthly", "bimonthly"] as const;
export type MonthlyInterval = (typeof monthlyIntervals)[number];
/** Amounts by calendar month, 1 to 12. A month that is missing uses the schedule's usual amount. */
export type MonthAmounts = Partial<Record<number, number>>;
/** What a bill came to in one month (`YYYY-MM`). */
export type PastBill = { month: string; amount: number };
/** Bills from before `month` were for a different household, so they are raised or lowered by `percent`. */
export type HouseholdChange = { month: string; percent: number };

export const maxPastMonths = 24;
export const percentLimits = { min: -90, max: 500 } as const;

export const isMonthlyInterval = (interval: string): interval is MonthlyInterval => monthlyIntervals.some((item) => item === interval);
export const monthNumber = (month: string) => Number(month.slice(5, 7));

/** The calendar months a schedule falls in. */
export function scheduleMonths(startDate: string, interval: MonthlyInterval): number[] {
  const months = Array.from({ length: 12 }, (_, index) => index + 1);
  return interval === "monthly" ? months : months.filter((month) => (month - monthNumber(startDate)) % 2 === 0);
}

export function amountForMonth(schedule: { amount: number; monthAmounts: MonthAmounts }, month: string): number {
  return schedule.monthAmounts[monthNumber(month)] ?? schedule.amount;
}

/**
 * Sorts payments into the months their bills belong to. Each goes to the closest due date, because a bill due
 * on the 31st is often taken on the 1st or 2nd of the next month.
 */
export function pastBills(
  payments: readonly { date: string; amount: number }[],
  rule: { startDate: string; interval: MonthlyInterval; windowDays: number },
  today: string,
): PastBill[] {
  const step = rule.interval === "bimonthly" ? 2 : 1;
  const oldest = shiftDate(today, -31 * maxPastMonths);
  let first = rule.startDate.slice(0, 7);
  while (first >= shiftMonth(oldest.slice(0, 7), -step)) first = shiftMonth(first, -step);
  const occurrences = recurrenceOccurrences(
    { startDate: `${first}-${rule.startDate.slice(8)}`, endDate: null, interval: rule.interval },
    shiftDate(today, 31 * step),
  );
  const day = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;
  const months = new Map<string, number[]>();
  for (const { date, amount } of payments) {
    if (date < oldest || date > today) continue;
    let closest: { month: string; distance: number } | undefined;
    for (const occurrence of occurrences) {
      const early = day(occurrence.date) - day(date);
      const distance = Math.max(early, -early - rule.windowDays, 0);
      if (!closest || distance < closest.distance) closest = { month: occurrence.month, distance };
    }
    if (closest) months.set(closest.month, [...(months.get(closest.month) ?? []), amount]);
  }
  return [...months].map(([month, amounts]) => ({ month, amount: sumMoney(amounts) }))
    .filter(({ amount }) => amount > 0)
    .sort((left, right) => left.month.localeCompare(right.month));
}

/** Rounds up to a multiple of `step`. */
export function roundUpTo(amount: bigint, step: bigint): number {
  return minorUnits(((amount + step - 1n) / step) * step);
}

const threeFigures = (amount: bigint) => 10n ** BigInt(Math.max(0, amount.toString().length - 3));

/** Rounds up to three figures, so a worked-out amount doesn't look exact. */
export function roundUp(amount: bigint): number {
  return roundUpTo(amount, threeFigures(amount));
}

/** Steps worth rounding these amounts to, fitted to the largest: 100, 500 and 1,000 for a bill of 22,600. */
export function roundingSteps(amounts: readonly number[]): number[] {
  const unit = Number(threeFigures(BigInt(Math.max(0, ...amounts))));
  return [unit, unit * 5, unit * 10];
}

const estimate = (amount: number, percent: number) => roundUp((BigInt(amount) * BigInt(100 + percent) + 99n) / 100n);

export type FilledMonth = { amount: number; from: string; estimated: boolean };

function latestBills(bills: readonly PastBill[]): Map<number, PastBill> {
  const latest = new Map<number, PastBill>();
  for (const bill of bills) {
    const known = latest.get(monthNumber(bill.month));
    if (!known || known.month < bill.month) latest.set(monthNumber(bill.month), bill);
  }
  return latest;
}

/** What was really paid: the latest bill for each calendar month, and the one a year before it. */
export function compareMonths(bills: readonly PastBill[]): Map<number, { latest: PastBill; before: PastBill | null }> {
  return new Map([...latestBills(bills)].map(([month, latest]) =>
    [month, { latest, before: bills.find((bill) => bill.month === shiftMonth(latest.month, -12)) ?? null }]));
}

/** The latest bill for each calendar month. Bills from before the household changed are adjusted. */
export function fillMonths(bills: readonly PastBill[], change: HouseholdChange | null): Map<number, FilledMonth> {
  return new Map([...latestBills(bills)].map(([month, bill]) => {
    const estimated = Boolean(change && change.percent !== 0 && bill.month < change.month);
    return [month, { amount: estimated ? estimate(bill.amount, change!.percent) : bill.amount, from: bill.month, estimated }];
  }));
}

/** How much bills rose, to the nearest 5%: months since the change against the same months a year earlier. */
export function suggestedPercent(bills: readonly PastBill[], changeMonth: string): number | null {
  const amounts = new Map(bills.map(({ month, amount }) => [month, amount]));
  const pairs = bills.flatMap(({ month, amount }) => {
    const yearBefore = shiftMonth(month, -12);
    const before = amounts.get(yearBefore);
    return month >= changeMonth && yearBefore < changeMonth && before ? [{ before, after: amount }] : [];
  });
  if (!pairs.length) return null;
  const ratio = sumMoney(pairs.map(({ after }) => after)) / sumMoney(pairs.map(({ before }) => before));
  const percent = Math.round((ratio - 1) * 20) * 5;
  return Math.min(percentLimits.max, Math.max(percentLimits.min, percent));
}
