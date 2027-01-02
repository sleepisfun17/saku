import { randomUUID } from "node:crypto";
import { and, eq, gte, inArray, isNull, lte } from "drizzle-orm";
import { assertDate, generateCycles, holidayRules, localDate, paydayForMonth, shiftDate, shiftMonth } from "../domain/cycleEngine";
import { amountForMonth, isMonthlyInterval, maxPastMonths, pastBills, scheduleMonths, type MonthAmounts, type MonthlyInterval, type PastBill } from "../domain/monthAmounts";
import { recurrenceOccurrences } from "../domain/recurrence";
import { minorUnits } from "../domain/money";
import { ensureCycleMonths, readSettings, type BudgetDatabase } from ".";
import { saveLedgerEntry } from "./ledger";
import { accounts, payCycles, plannedCashEntries, recurrenceIntervals, recurringCashEntries, recurringCashMonthAmounts, recurringCashResolutions, transactions } from "./schema";
import { userError } from "../i18n/errors";

type ScheduleRow = typeof recurringCashEntries.$inferSelect;
export type Schedule = ScheduleRow & { monthAmounts: MonthAmounts };

function withMonthAmounts({ db }: BudgetDatabase, rows: ScheduleRow[]): Schedule[] {
  const saved = rows.length ? db.select().from(recurringCashMonthAmounts)
    .where(inArray(recurringCashMonthAmounts.scheduleId, rows.map(({ id }) => id))).all() : [];
  return rows.map((row) => ({
    ...row,
    monthAmounts: Object.fromEntries(saved.filter(({ scheduleId }) => scheduleId === row.id).map(({ month, amount }) => [month, amount])),
  }));
}

function paydaysThrough(database: BudgetDatabase, schedule: ScheduleRow, end: string) {
  if (schedule.interval !== "payday" || schedule.startDate > end) return [];
  const cycles = ensureCycleMonths(database, shiftMonth(schedule.startDate.slice(0, 7), -1), shiftMonth(end.slice(0, 7), 1));
  return [...cycles.values()].map(({ startDate }) => startDate).sort();
}

/** The first month whose paydays matter: that of the oldest "each payday" schedule, or `month` if that is earlier. */
export function firstPaydayMonth({ db }: BudgetDatabase, month: string): string {
  const earliest = db.select({ startDate: recurringCashEntries.startDate }).from(recurringCashEntries)
    .where(eq(recurringCashEntries.interval, "payday")).orderBy(recurringCashEntries.startDate).get()?.startDate.slice(0, 7);
  return earliest && earliest < month ? earliest : month;
}

/** Paydays for a range of months: the saved ones, and beyond them what today's settings give. Saves nothing. */
export function projectedPaydays(database: BudgetDatabase, firstMonth: string, lastMonth: string): string[] {
  const settings = readSettings(database);
  const saved = database.db.select().from(payCycles).orderBy(payCycles.nominalMonth).all();
  const first = saved[0];
  const last = saved.at(-1);
  if (!first || !last) return generateCycles(firstMonth, lastMonth, settings).map(({ startDate }) => startDate);
  const paydays = saved.map(({ startDate }) => startDate);
  for (let month = shiftMonth(first.nominalMonth, -1); month >= firstMonth; month = shiftMonth(month, -1)) {
    paydays.unshift(paydayForMonth(month, settings));
  }
  for (let month = shiftMonth(last.nominalMonth, 1); month <= lastMonth; month = shiftMonth(month, 1)) {
    // The next saved cycle will start right after the last one, even when the payday rule has changed since.
    paydays.push(month === shiftMonth(last.nominalMonth, 1) ? shiftDate(last.endDate, 1) : paydayForMonth(month, settings));
  }
  return paydays;
}

/** Without an account, covers all of them. Pass `paydays` to look ahead without saving pay cycles. */
export function scheduledOccurrences(database: BudgetDatabase, accountId: string | undefined, through: string, paydays?: readonly string[]) {
  const { db } = database;
  const settings = readSettings(database);
  const calendar = { holidays: settings.holidays, publicHolidays: settings.publicHolidays };
  const schedules = withMonthAmounts(database, db.select().from(recurringCashEntries)
    .where(accountId === undefined ? undefined : eq(recurringCashEntries.accountId, accountId)).orderBy(recurringCashEntries.title).all());
  const resolutions = schedules.length ? db.select().from(recurringCashResolutions)
    .where(inArray(recurringCashResolutions.scheduleId, schedules.map(({ id }) => id))).all() : [];
  const resolved = new Set(resolutions.map(({ scheduleId, dueDate }) => `${scheduleId}:${dueDate}`));
  const occurrences = schedules.filter(({ active }) => active).flatMap((schedule) =>
    recurrenceOccurrences(schedule, through, paydays ?? paydaysThrough(database, schedule, through), calendar)
      .filter(({ date }) => !resolved.has(`${schedule.id}:${date}`))
      .map(({ date: dueDate, month }) => ({
        scheduleId: schedule.id,
        dueDate,
        dueDateEnd: schedule.windowDays > 0 ? shiftDate(dueDate, schedule.windowDays) : null,
        windowDays: schedule.windowDays,
        title: schedule.title,
        amount: amountForMonth(schedule, month),
      })))
    .sort((left, right) => left.dueDate.localeCompare(right.dueDate));
  return { schedules, occurrences };
}

/** What a category's payments came to in each month this schedule repeats, so its monthly amounts can start from them. */
export function pastBillsForCategory(
  database: BudgetDatabase,
  input: { categoryId: string; income: boolean; startDate: string; interval: MonthlyInterval; windowDays: number },
): PastBill[] {
  const today = localDate(readSettings(database).timeZone);
  const payments = database.db.select({ date: transactions.date, amount: transactions.amount }).from(transactions)
    .where(and(eq(transactions.categoryId, input.categoryId), isNull(transactions.transferTransactionId),
      gte(transactions.date, shiftDate(today, -31 * maxPastMonths)), lte(transactions.date, today))).all()
    .map(({ date, amount }) => ({ date, amount: input.income ? amount : minorUnits(-amount) }));
  return pastBills(payments, { ...input, startDate: assertDate(input.startDate) }, today);
}

export function saveRecurringCash(
  { db, sqlite }: BudgetDatabase,
  input: Omit<ScheduleRow, "id" | "active" | "windowDays" | "businessDayRule"> & {
    id?: string;
    windowDays?: number;
    businessDayRule?: ScheduleRow["businessDayRule"];
    /** Replaces the saved monthly amounts; leaving it out clears them. */
    monthAmounts?: MonthAmounts;
  },
) {
  const { id, windowDays = 0, businessDayRule = "exact", monthAmounts = {}, ...rest } = input;
  const fields = { ...rest, windowDays, businessDayRule };
  fields.title = fields.title.trim();
  if (!fields.title || fields.title.length > 100) throw userError("errors.forecast.nameLength");
  if (!minorUnits(fields.amount)) throw userError("errors.money.positive");
  if (!Number.isInteger(fields.windowDays) || fields.windowDays < 0 || fields.windowDays > 28) {
    throw userError("errors.forecast.dueWindow");
  }
  if (!holidayRules.includes(fields.businessDayRule)) throw userError("errors.forecast.businessDayRule");
  assertDate(fields.startDate);
  if (fields.endDate && assertDate(fields.endDate) < fields.startDate) throw userError("errors.forecast.endDate");
  if (!recurrenceIntervals.includes(fields.interval)) throw userError("errors.forecast.repeatInterval");
  const months = isMonthlyInterval(fields.interval) ? scheduleMonths(fields.startDate, fields.interval) : [];
  const monthRows = months.flatMap((month) => (monthAmounts[month] === undefined ? [] : [{ month, amount: minorUnits(monthAmounts[month]) }]));
  if (monthRows.some(({ amount }) => !amount || amount < 0 !== fields.amount < 0)) throw userError("errors.money.positive");
  const saveMonths = (scheduleId: string) => {
    db.delete(recurringCashMonthAmounts).where(eq(recurringCashMonthAmounts.scheduleId, scheduleId)).run();
    if (monthRows.length) db.insert(recurringCashMonthAmounts).values(monthRows.map((row) => ({ scheduleId, ...row }))).run();
  };
  return sqlite.transaction(() => {
    if (!db.select().from(accounts).where(and(eq(accounts.id, fields.accountId), eq(accounts.closed, false))).get()) {
      throw userError("errors.account.chooseOpen");
    }
    if (id) {
      if (!db.update(recurringCashEntries).set(fields).where(and(eq(recurringCashEntries.id, id),
        eq(recurringCashEntries.accountId, fields.accountId))).run().changes) throw userError("errors.forecast.scheduleNotFound");
      saveMonths(id);
      return id;
    }
    const scheduleId = randomUUID();
    db.insert(recurringCashEntries).values({ id: scheduleId, ...fields }).run();
    saveMonths(scheduleId);
    return scheduleId;
  }).immediate();
}

export function toggleRecurringCash({ db }: BudgetDatabase, id: string, active: boolean) {
  if (!db.update(recurringCashEntries).set({ active }).where(eq(recurringCashEntries.id, id)).run().changes) {
    throw userError("errors.forecast.scheduleNotFound");
  }
}

/** Deletes a schedule and its record of handled dates. Transactions already in the ledger stay. */
export function deleteRecurringCash({ db, sqlite }: BudgetDatabase, id: string) {
  sqlite.transaction(() => {
    db.delete(recurringCashResolutions).where(eq(recurringCashResolutions.scheduleId, id)).run();
    db.delete(recurringCashMonthAmounts).where(eq(recurringCashMonthAmounts.scheduleId, id)).run();
    if (!db.delete(recurringCashEntries).where(eq(recurringCashEntries.id, id)).run().changes) {
      throw userError("errors.forecast.scheduleNotFound");
    }
  }).immediate();
}

export function resolveRecurringCash(
  database: BudgetDatabase,
  scheduleId: string,
  date: string,
  transactionDate?: string,
  actualMagnitude?: number,
  existingTransactionId?: string,
) {
  const { db, sqlite } = database;
  const dueDate = assertDate(date);
  return sqlite.transaction(() => {
    const resolution = db.select().from(recurringCashResolutions).where(and(eq(recurringCashResolutions.scheduleId, scheduleId),
      eq(recurringCashResolutions.dueDate, dueDate))).get();
    if (resolution) return resolution.transactionId;
    const [schedule] = withMonthAmounts(database, db.select().from(recurringCashEntries).where(eq(recurringCashEntries.id, scheduleId)).all());
    const settings = readSettings(database);
    const calendar = { holidays: settings.holidays, publicHolidays: settings.publicHolidays };
    const occurrence = schedule?.active
      ? recurrenceOccurrences(schedule, dueDate, paydaysThrough(database, schedule, dueDate), calendar).find((item) => item.date === dueDate)
      : undefined;
    if (!schedule || !occurrence) {
      throw userError("errors.forecast.occurrenceGone");
    }

    if (existingTransactionId) {
      const existing = db.select().from(transactions).where(eq(transactions.id, existingTransactionId)).get();
      if (!existing || existing.accountId !== schedule.accountId || existing.parentTransactionId) {
        throw userError("errors.forecast.chooseAccountTransaction");
      }
      const alreadyLinked = db.select({ id: recurringCashResolutions.transactionId }).from(recurringCashResolutions)
        .where(eq(recurringCashResolutions.transactionId, existingTransactionId)).get()
        ?? db.select({ id: plannedCashEntries.id }).from(plannedCashEntries)
          .where(eq(plannedCashEntries.transactionId, existingTransactionId)).get();
      if (alreadyLinked) throw userError("errors.forecast.alreadyLinked");
      db.insert(recurringCashResolutions).values({ scheduleId, dueDate, transactionId: existingTransactionId }).run();
      return existingTransactionId;
    }

    let resolvedAmount = amountForMonth(schedule, occurrence.month);
    if (actualMagnitude !== undefined) {
      const magnitude = minorUnits(actualMagnitude);
      if (magnitude <= 0) throw userError("errors.money.positive");
      resolvedAmount = schedule.amount < 0 ? -magnitude : magnitude;
    }
    const transactionId = transactionDate === undefined ? null : saveLedgerEntry(database, {
      accountId: schedule.accountId, date: assertDate(transactionDate), amount: resolvedAmount, payeeName: schedule.title,
      categoryId: schedule.categoryId, status: "uncleared", notes: "", useBackupAccount: true,
    });
    db.insert(recurringCashResolutions).values({ scheduleId, dueDate, transactionId }).run();
    return transactionId;
  }).immediate();
}
