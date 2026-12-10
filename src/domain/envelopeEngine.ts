import { addMonths, assertDate, type PayCycle } from "./cycleEngine";
import { minorUnits, sumMoney } from "./money";
import { userError } from "../i18n/errors";

export const rolloverModes = ["carry_over", "reset_zero", "sweep_to_category"] as const;
export const fundingGoalTypes = ["none", "fixed_per_cycle", "target_by_date", "cap_max"] as const;
export type RolloverMode = (typeof rolloverModes)[number];
export type FundingGoalType = (typeof fundingGoalTypes)[number];
/** Repeat intervals (in months) offered for a target-by-date goal. */
export const fundingRepeatOptions = [1, 3, 6, 12] as const;
export const maxFundingRepeatMonths = 24;

export interface Envelope {
  categoryId: string;
  budgeted: number;
  activity: number;
  rolloverMode: RolloverMode;
  sweepTargetId?: string | null;
  carryOverspending?: boolean;
}

export function envelopeBalances(envelopes: readonly Envelope[], opening: ReadonlyMap<string, number>) {
  return envelopes.map((envelope) => {
    const carried = opening.get(envelope.categoryId) ?? 0;
    return { ...envelope, carried, available: sumMoney([carried, envelope.budgeted, envelope.activity]) };
  });
}

export function closeCycle(envelopes: readonly (Envelope & { available: number })[]) {
  const rollover = new Map<string, number>();
  const released: number[] = [];
  const categories = new Set(envelopes.map(({ categoryId }) => categoryId));
  const add = (id: string, amount: number) => rollover.set(id, sumMoney([rollover.get(id) ?? 0, amount]));

  // Sweeps are evaluated against the closing balances, so an incoming sweep remains in its target next cycle.
  for (const { categoryId, rolloverMode, available, sweepTargetId, carryOverspending = true } of envelopes) {
    minorUnits(available);
    switch (rolloverMode) {
      case "carry_over":
        add(categoryId, carryOverspending ? available : Math.max(available, 0));
        if (!carryOverspending && available < 0) released.push(available);
        break;
      case "reset_zero":
        released.push(available);
        break;
      case "sweep_to_category":
        if (!sweepTargetId || sweepTargetId === categoryId || !categories.has(sweepTargetId)) {
          throw userError("errors.budget.sweepTarget");
        }
        add(available > 0 ? sweepTargetId : categoryId, available);
        break;
    }
  }
  return { rollover, releasedToBudget: sumMoney(released) };
}

export function availableToBudget(onBudgetBalance: number, envelopes: readonly { available: number }[]): number {
  return sumMoney([onBudgetBalance, ...envelopes.map(({ available }) => -available)]);
}

type FundingGoal = { type: FundingGoalType; amount?: number | null; targetDate?: string | null; repeatMonths?: number | null };

/**
 * The due date a target-by-date goal works toward during a cycle. A repeating goal keeps an
 * occurrence through the cycle that contains it, then moves on to the next occurrence.
 */
export function goalTargetDate(targetDate: string, repeatMonths: number | null | undefined, cycle: Pick<PayCycle, "startDate">): string {
  assertDate(targetDate);
  if (!repeatMonths || targetDate >= cycle.startDate) return targetDate;
  if (!Number.isInteger(repeatMonths) || repeatMonths < 1 || repeatMonths > maxFundingRepeatMonths) {
    throw userError("errors.budget.goalRepeat", { max: maxFundingRepeatMonths });
  }
  // Count whole steps from the original date so a day like the 31st is not worn down by short months.
  const [fromYear, fromMonth] = targetDate.split("-").map(Number);
  const [toYear, toMonth] = cycle.startDate.split("-").map(Number);
  let step = Math.max(1, Math.floor(((toYear - fromYear) * 12 + toMonth - fromMonth) / repeatMonths));
  while (addMonths(targetDate, step * repeatMonths) < cycle.startDate) step++;
  return addMonths(targetDate, step * repeatMonths);
}

export function suggestedFunding(
  goal: FundingGoal,
  available: number,
  budgeted: number,
  currentCycle: PayCycle,
  laterCycles: readonly PayCycle[],
): number {
  const amount = minorUnits(goal.amount ?? 0);
  if (amount < 0) throw userError("errors.budget.goalNegative");
  if (goal.type === "none") return 0;
  if (goal.type === "fixed_per_cycle") return Math.max(0, sumMoney([amount, -budgeted]));

  const shortfall = Math.max(0, sumMoney([amount, -available]));
  if (goal.type === "cap_max") return shortfall;
  const target = goalTargetDate(goal.targetDate ?? "", goal.repeatMonths, currentCycle);
  if (!shortfall) return 0;
  const cycles = 1 + laterCycles.filter(({ startDate }) => startDate > currentCycle.startDate && startDate <= target).length;
  const thisCycle = BigInt(budgeted);
  const totalNeeded = BigInt(amount) - BigInt(available) + thisCycle;
  const installment = totalNeeded > 0n ? (totalNeeded + BigInt(cycles) - 1n) / BigInt(cycles) : 0n;
  return installment > thisCycle ? minorUnits(installment - thisCycle) : 0;
}

export function fixedBillDueDate(cycle: PayCycle, dueDay: number): string | null {
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) throw userError("errors.budget.billDay");
  const [year, month] = cycle.startDate.split("-").map(Number);
  for (let offset = 0; offset < 3; offset++) {
    const monthEnd = new Date(0);
    monthEnd.setUTCFullYear(year, month + offset, 0);
    const date = `${monthEnd.toISOString().slice(0, 7)}-${String(Math.min(dueDay, monthEnd.getUTCDate())).padStart(2, "0")}`;
    if (date >= cycle.startDate && date <= cycle.endDate) return date;
  }
  return null;
}
