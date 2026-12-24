import { eq } from "drizzle-orm";
import { billSaving, isUnevenBill, yearTotal, type BillSaving } from "../domain/billSaving";
import { shiftDate, shiftMonth, type PayCycle } from "../domain/cycleEngine";
import { minorUnits, sumMoney } from "../domain/money";
import type { BudgetDatabase } from ".";
import { firstPaydayMonth, projectedPaydays, scheduledOccurrences } from "./recurrence";
import { accounts } from "./schema";

const cyclesAhead = 12;

type Envelope = {
  categoryId: string; available: number; budgeted: number; rolloverMode: string;
  rule?: { fundingGoalType: string };
};

/**
 * How much to set aside for categories whose bills change through the year. Leaves out envelopes that have
 * their own goal, or that give up their leftovers and so can't save anything. Only reads.
 */
export function billSavings(database: BudgetDatabase, cycle: PayCycle, envelopes: readonly Envelope[]): Map<string, BillSaving> {
  const lastMonth = shiftMonth(cycle.nominalMonth, cyclesAhead);
  const paydays = projectedPaydays(database, firstPaydayMonth(database, cycle.nominalMonth), lastMonth);
  const later = paydays.filter((payday) => payday > cycle.startDate).slice(0, cyclesAhead);
  const { schedules, occurrences } = scheduledOccurrences(database, undefined, shiftDate(later.at(-1)!, -1), paydays);
  const onBudget = new Set(database.db.select({ id: accounts.id }).from(accounts).where(eq(accounts.onBudget, true)).all().map(({ id }) => id));
  const payments = schedules.filter(({ active, amount, accountId, endDate }) =>
    active && amount < 0 && onBudget.has(accountId) && (!endDate || endDate >= cycle.startDate));

  const savings = new Map<string, BillSaving>();
  for (const { categoryId, available, budgeted, rolloverMode, rule } of envelopes) {
    const own = payments.filter((schedule) => schedule.categoryId === categoryId);
    if (!own.some(isUnevenBill) || rolloverMode !== "carry_over" || (rule && rule.fundingGoalType !== "none")) continue;
    const ids = new Set(own.map(({ id }) => id));
    savings.set(categoryId, billSaving({
      yearly: minorUnits(-sumMoney(own.map(yearTotal))), available, budgeted, paydays: later.slice(0, -1),
      // Anything older was most likely paid without being marked.
      bills: occurrences.filter(({ scheduleId, dueDate }) => ids.has(scheduleId) && dueDate >= cycle.startDate)
        .map(({ dueDate, amount }) => ({ date: dueDate, amount: -amount })),
    }));
  }
  return savings;
}
