import { assertDate, shiftDate } from "./cycleEngine";
import { sumMoney } from "./money";

export type Bill = {
  key: string;
  source: "recurring" | "plan";
  /** The schedule or plan this bill comes from. */
  id: string;
  accountId: string;
  accountName: string;
  title: string;
  dueDate: string;
  dueDateEnd: string | null;
  /** What has to be paid, or what was paid. Always from the payer's side, so a refund is negative. */
  amount: number;
  status: "open" | "overdue" | "paid" | "skipped";
};

/** Six Monday-first weeks, so every month takes the same space. */
export function monthGrid(month: string): string[] {
  const first = assertDate(`${month}-01`);
  const weekday = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, index) => shiftDate(first, index - weekday));
}

const isUnpaid = ({ status }: Bill) => status === "open" || status === "overdue";
const total = (bills: Bill[]) => sumMoney(bills.map(({ amount }) => amount));

/**
 * What a calendar month still costs. The current month also carries bills left unpaid from earlier months;
 * a past month reports what was paid.
 */
export function monthBills(bills: Bill[], month: string, today: string, paydays: readonly string[]) {
  const currentMonth = today.slice(0, 7);
  const period = month < currentMonth ? "past" as const : month === currentMonth ? "current" as const : "future" as const;
  const inMonth = bills.filter(({ dueDate }) => dueDate.startsWith(month));
  if (period === "past") {
    return { period, total: total(inMonth.filter(({ status }) => status === "paid")), list: inMonth, payday: null, beforePayday: 0 };
  }

  const unpaid = bills.filter(isUnpaid);
  const list = unpaid.filter(({ dueDate }) => (period === "current" ? dueDate.slice(0, 7) <= month : dueDate.startsWith(month)));
  const from = period === "current" ? today : `${month}-01`;
  const payday = paydays.find((date) => (period === "current" ? date > from : date.startsWith(month))) ?? null;
  const beforePayday = payday
    ? total(unpaid.filter(({ dueDate }) => dueDate < payday && (period === "current" || dueDate >= from)))
    : 0;
  return { period, total: total(list), list, payday, beforePayday };
}

export function sortBills(bills: Bill[], by: "date" | "amount"): Bill[] {
  return [...bills].sort((left, right) =>
    Number(right.status === "overdue") - Number(left.status === "overdue")
    || (by === "amount" ? right.amount - left.amount : 0)
    || left.dueDate.localeCompare(right.dueDate)
    || right.amount - left.amount);
}
