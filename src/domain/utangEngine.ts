import { minorUnits, sumMoney } from "./money";
import { userError } from "../i18n/errors";

export const utangDirections = ["lent", "borrowed"] as const;
export const utangStatuses = ["open", "partial", "settled"] as const;
export type UtangDirection = (typeof utangDirections)[number];
export type UtangStatus = (typeof utangStatuses)[number];

export interface UtangBalance {
  direction: UtangDirection;
  principalAmount: number;
  remainingAmount: number;
  status: UtangStatus;
}

function positive(amount: number): number {
  if (minorUnits(amount) <= 0) throw userError("errors.money.positive");
  return amount;
}

export function openUtang(direction: UtangDirection, amount: number) {
  if (!utangDirections.includes(direction)) throw userError("errors.utang.chooseDirection");
  const principalAmount = positive(amount);
  const record: UtangBalance = { direction, principalAmount, remainingAmount: principalAmount, status: "open" };
  return { record, cashMovement: direction === "lent" ? -principalAmount : principalAmount };
}

export function repayUtang(record: UtangBalance, amount: number) {
  const payment = positive(amount);
  if (payment > minorUnits(record.remainingAmount)) throw userError("errors.utang.repaymentExceeds");
  const remainingAmount = sumMoney([record.remainingAmount, -payment]);
  const status: UtangStatus = remainingAmount === 0 ? "settled" : "partial";
  return { remainingAmount, status, cashMovement: record.direction === "lent" ? payment : -payment };
}

type LoanMovement = { id: string; date: string; notes: string; amount: number };

export function accountUtangBalance(direction: UtangDirection, movements: readonly LoanMovement[]) {
  let outstanding = 0;
  let principalAmount = 0;
  let firstAdvance: string | null = null;
  const payments: LoanMovement[] = [];
  const sign = direction === "borrowed" ? -1 : 1;
  // The ledger stores dates without times. Apply advances before repayments posted on the same day.
  const ordered = [...movements].sort((left, right) => left.date.localeCompare(right.date)
    || Number(sign * left.amount < 0) - Number(sign * right.amount < 0) || left.id.localeCompare(right.id));
  for (const movement of ordered) {
    const before = Math.max(0, outstanding);
    outstanding = sumMoney([outstanding, sign * movement.amount]);
    const change = sumMoney([Math.max(0, outstanding), -before]);
    if (change > 0) {
      principalAmount = sumMoney([principalAmount, change]);
      firstAdvance ??= movement.date;
    } else if (change < 0) payments.push({ ...movement, amount: -change });
  }
  const remainingAmount = Math.max(0, outstanding);
  const status: UtangStatus = remainingAmount === 0 ? "settled" : payments.length ? "partial" : "open";
  return { direction, principalAmount, remainingAmount, status, firstAdvance, payments };
}

export function summarizeUtang(records: readonly Pick<UtangBalance, "direction" | "remainingAmount">[]) {
  const owedToMe = sumMoney(records.filter(({ direction }) => direction === "lent").map(({ remainingAmount }) => remainingAmount));
  const iOwe = sumMoney(records.filter(({ direction }) => direction === "borrowed").map(({ remainingAmount }) => remainingAmount));
  return { owedToMe, iOwe, netPosition: sumMoney([owedToMe, -iOwe]) };
}
