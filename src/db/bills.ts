import { and, eq, gte, isNotNull, isNull, lte, lt } from "drizzle-orm";
import type { Bill } from "../domain/bills";
import { assertDate, localDate, shiftDate, shiftMonth } from "../domain/cycleEngine";
import { minorUnits } from "../domain/money";
import { amountForMonth } from "../domain/monthAmounts";
import { recurrenceOccurrences } from "../domain/recurrence";
import { readSettings, type BudgetDatabase } from ".";
import { accountPickerGroups } from "./accountSidebar";
import { linkableTransactions, type LinkableTransaction } from "./cashForecast";
import { projectedPaydays, scheduledOccurrences } from "./recurrence";
import { accounts, categories, plannedCashEntries, recurringCashEntries, recurringCashResolutions, transactions } from "./schema";

const MONTHS_EACH_WAY = 12;

/** Every scheduled payment in a year each way, across accounts. Only reads, so browsing ahead never fixes future pay cycles. */
export function billsWorkspace(database: BudgetDatabase, date?: string) {
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const settings = readSettings(database);
    const today = assertDate(date ?? localDate(settings.timeZone));
    const firstMonth = shiftMonth(today.slice(0, 7), -MONTHS_EACH_WAY);
    const lastMonth = shiftMonth(today.slice(0, 7), MONTHS_EACH_WAY);
    const firstDate = `${firstMonth}-01`;
    const lastDate = shiftDate(`${shiftMonth(lastMonth, 1)}-01`, -1);
    const accountList = new Map(db.select().from(accounts).all().map((account) => [account.id, account]));
    const accountName = (id: string) => accountList.get(id)?.name ?? "";
    const isOpen = (id: string) => accountList.get(id)?.closed === false;

    const earliest = db.select({ startDate: recurringCashEntries.startDate }).from(recurringCashEntries)
      .where(eq(recurringCashEntries.interval, "payday")).orderBy(recurringCashEntries.startDate).get()?.startDate.slice(0, 7);
    const paydays = projectedPaydays(database, earliest && earliest < firstMonth ? earliest : firstMonth, shiftMonth(lastMonth, 1));
    const { schedules, occurrences } = scheduledOccurrences(database, undefined, lastDate, paydays);
    const scheduleById = new Map(schedules.map((schedule) => [schedule.id, schedule]));
    const status = (dueDate: string, dueDateEnd: string | null) => ((dueDateEnd ?? dueDate) < today ? "overdue" as const : "open" as const);

    const upcoming = occurrences.flatMap(({ scheduleId, title, dueDate, dueDateEnd, amount }): Bill[] => {
      const { accountId } = scheduleById.get(scheduleId)!;
      return amount < 0 && isOpen(accountId) ? [{
        key: `recurring:${scheduleId}:${dueDate}`, source: "recurring", id: scheduleId, accountId, accountName: accountName(accountId),
        title, dueDate, dueDateEnd, amount: minorUnits(-amount), status: status(dueDate, dueDateEnd),
      }] : [];
    });
    // A skipped bill has no payment, so it shows what was expected that month.
    const calendar = { holidays: settings.holidays, publicHolidays: settings.publicHolidays };
    const expected = (id: string, dueDate: string) => {
      const schedule = scheduleById.get(id)!;
      const month = recurrenceOccurrences(schedule, dueDate, [], calendar).find(({ date }) => date === dueDate)?.month;
      return amountForMonth(schedule, month ?? dueDate);
    };
    const handled = db.select({ resolution: recurringCashResolutions, schedule: recurringCashEntries, paid: transactions.amount })
      .from(recurringCashResolutions)
      .innerJoin(recurringCashEntries, eq(recurringCashResolutions.scheduleId, recurringCashEntries.id))
      .leftJoin(transactions, eq(recurringCashResolutions.transactionId, transactions.id))
      .where(and(lt(recurringCashEntries.amount, 0), gte(recurringCashResolutions.dueDate, firstDate), lte(recurringCashResolutions.dueDate, lastDate)))
      .all().map(({ resolution: { dueDate }, schedule, paid }): Bill => ({
        key: `recurring:${schedule.id}:${dueDate}`, source: "recurring", id: schedule.id, accountId: schedule.accountId,
        accountName: accountName(schedule.accountId), title: schedule.title, dueDate, dueDateEnd: null,
        amount: minorUnits(-(paid ?? expected(schedule.id, dueDate))), status: paid === null ? "skipped" : "paid",
      }));

    const plans = db.select().from(plannedCashEntries)
      .where(and(lt(plannedCashEntries.amount, 0), isNull(plannedCashEntries.transactionId), lte(plannedCashEntries.dueDate, lastDate))).all()
      .filter(({ accountId }) => isOpen(accountId));
    const planBill = ({ id, accountId, title, dueDate, dueDateEnd }: (typeof plans)[number]) =>
      ({ key: `plan:${id}`, source: "plan" as const, id, accountId, accountName: accountName(accountId), title, dueDate, dueDateEnd });
    const paidPlans = db.select({ plan: plannedCashEntries, paid: transactions.amount }).from(plannedCashEntries)
      .innerJoin(transactions, eq(plannedCashEntries.transactionId, transactions.id))
      .where(and(lt(plannedCashEntries.amount, 0), isNotNull(plannedCashEntries.transactionId),
        gte(plannedCashEntries.dueDate, firstDate), lte(plannedCashEntries.dueDate, lastDate))).all();

    const bills: Bill[] = [
      ...upcoming, ...handled,
      ...plans.map((plan): Bill => ({ ...planBill(plan), amount: minorUnits(-plan.amount), status: status(plan.dueDate, plan.dueDateEnd) })),
      ...paidPlans.map(({ plan, paid }): Bill => ({ ...planBill(plan), amount: minorUnits(-paid), status: "paid" })),
    ].sort((left, right) => left.dueDate.localeCompare(right.dueDate) || right.amount - left.amount);

    const payable = new Set(bills.filter((bill) => bill.status === "open" || bill.status === "overdue").map(({ accountId }) => accountId));
    const linkable: Record<string, LinkableTransaction[]> = {};
    for (const accountId of payable) linkable[accountId] = linkableTransactions(database, accountId, today, today);

    return {
      settings, today, firstMonth, lastMonth, bills, plans, linkable,
      paydays: paydays.filter((payday) => payday >= firstDate),
      schedules: schedules.filter(({ amount }) => amount < 0),
      accountGroups: accountPickerGroups(database),
      categoryList: db.select({ id: categories.id, name: categories.name, isIncome: categories.isIncome }).from(categories)
        .where(eq(categories.hidden, false)).orderBy(categories.name).all(),
    };
  })();
}
