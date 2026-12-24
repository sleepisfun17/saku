import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { assertDate, generateCycles, holidayRules, paydayForMonth, shiftDate, shiftMonth } from "../domain/cycleEngine";
import { recurrenceDates } from "../domain/recurrence";
import { minorUnits } from "../domain/money";
import { ensureCycleMonths, readSettings, type BudgetDatabase } from ".";
import { saveLedgerEntry } from "./ledger";
import { accounts, payCycles, plannedCashEntries, recurrenceIntervals, recurringCashEntries, recurringCashResolutions, transactions } from "./schema";
import { userError } from "../i18n/errors";

type Schedule = typeof recurringCashEntries.$inferSelect;

function paydaysThrough(database: BudgetDatabase, schedule: Schedule, end: string) {
  if (schedule.interval !== "payday" || schedule.startDate > end) return [];
  const cycles = ensureCycleMonths(database, shiftMonth(schedule.startDate.slice(0, 7), -1), shiftMonth(end.slice(0, 7), 1));
  return [...cycles.values()].map(({ startDate }) => startDate).sort();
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
  const schedules = db.select().from(recurringCashEntries).where(accountId === undefined ? undefined : eq(recurringCashEntries.accountId, accountId))
    .orderBy(recurringCashEntries.title).all();
  const resolutions = schedules.length ? db.select().from(recurringCashResolutions)
    .where(inArray(recurringCashResolutions.scheduleId, schedules.map(({ id }) => id))).all() : [];
  const resolved = new Set(resolutions.map(({ scheduleId, dueDate }) => `${scheduleId}:${dueDate}`));
  const occurrences = schedules.filter(({ active }) => active).flatMap((schedule) =>
    recurrenceDates(schedule, through, paydays ?? paydaysThrough(database, schedule, through), calendar)
      .filter((dueDate) => !resolved.has(`${schedule.id}:${dueDate}`))
      .map((dueDate) => ({
        scheduleId: schedule.id,
        dueDate,
        dueDateEnd: schedule.windowDays > 0 ? shiftDate(dueDate, schedule.windowDays) : null,
        windowDays: schedule.windowDays,
        title: schedule.title,
        amount: schedule.amount,
      })))
    .sort((left, right) => left.dueDate.localeCompare(right.dueDate));
  return { schedules, occurrences };
}

export function saveRecurringCash(
  { db, sqlite }: BudgetDatabase,
  input: Omit<Schedule, "id" | "active" | "windowDays" | "businessDayRule"> & {
    id?: string;
    windowDays?: number;
    businessDayRule?: Schedule["businessDayRule"];
  },
) {
  const { id, windowDays = 0, businessDayRule = "exact", ...rest } = input;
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
  return sqlite.transaction(() => {
    if (!db.select().from(accounts).where(and(eq(accounts.id, fields.accountId), eq(accounts.closed, false))).get()) {
      throw userError("errors.account.chooseOpen");
    }
    if (id) {
      if (!db.update(recurringCashEntries).set(fields).where(and(eq(recurringCashEntries.id, id),
        eq(recurringCashEntries.accountId, fields.accountId))).run().changes) throw userError("errors.forecast.scheduleNotFound");
      return id;
    }
    const scheduleId = randomUUID();
    db.insert(recurringCashEntries).values({ id: scheduleId, ...fields }).run();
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
    const schedule = db.select().from(recurringCashEntries).where(eq(recurringCashEntries.id, scheduleId)).get();
    const settings = readSettings(database);
    const calendar = { holidays: settings.holidays, publicHolidays: settings.publicHolidays };
    if (!schedule?.active || !recurrenceDates(schedule, dueDate, paydaysThrough(database, schedule, dueDate), calendar).includes(dueDate)) {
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

    let resolvedAmount = schedule.amount;
    if (actualMagnitude !== undefined) {
      const magnitude = minorUnits(actualMagnitude);
      if (magnitude <= 0) throw userError("errors.money.positive");
      resolvedAmount = schedule.amount < 0 ? -magnitude : magnitude;
    }
    const transactionId = transactionDate === undefined ? null : saveLedgerEntry(database, {
      accountId: schedule.accountId, date: assertDate(transactionDate), amount: resolvedAmount, payeeName: schedule.title,
      categoryId: schedule.categoryId, status: "uncleared", notes: "",
    });
    db.insert(recurringCashResolutions).values({ scheduleId, dueDate, transactionId }).run();
    return transactionId;
  }).immediate();
}
