import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { assertDate, shiftMonth } from "../domain/cycleEngine";
import { recurrenceDates } from "../domain/recurrence";
import { minorUnits } from "../domain/money";
import { ensureCycleMonths, type BudgetDatabase } from ".";
import { saveLedgerEntry } from "./ledger";
import { accounts, recurrenceIntervals, recurringCashEntries, recurringCashResolutions } from "./schema";

type Schedule = typeof recurringCashEntries.$inferSelect;

function paydaysThrough(database: BudgetDatabase, schedule: Schedule, end: string) {
  if (schedule.interval !== "payday" || schedule.startDate > end) return [];
  const cycles = ensureCycleMonths(database, shiftMonth(schedule.startDate.slice(0, 7), -1), shiftMonth(end.slice(0, 7), 1));
  return [...cycles.values()].map(({ startDate }) => startDate).sort();
}

export function scheduledOccurrences(database: BudgetDatabase, accountId: string, through: string) {
  const { db } = database;
  const schedules = db.select().from(recurringCashEntries).where(eq(recurringCashEntries.accountId, accountId))
    .orderBy(recurringCashEntries.title).all();
  const resolutions = schedules.length ? db.select().from(recurringCashResolutions)
    .where(inArray(recurringCashResolutions.scheduleId, schedules.map(({ id }) => id))).all() : [];
  const resolved = new Set(resolutions.map(({ scheduleId, dueDate }) => `${scheduleId}:${dueDate}`));
  const occurrences = schedules.filter(({ active }) => active).flatMap((schedule) =>
    recurrenceDates(schedule, through, paydaysThrough(database, schedule, through))
      .filter((dueDate) => !resolved.has(`${schedule.id}:${dueDate}`))
      .map((dueDate) => ({ scheduleId: schedule.id, dueDate, title: schedule.title, amount: schedule.amount })))
    .sort((left, right) => left.dueDate.localeCompare(right.dueDate));
  return { schedules, occurrences };
}

export function saveRecurringCash({ db, sqlite }: BudgetDatabase, input: Omit<Schedule, "id" | "active"> & { id?: string }) {
  const { id, ...fields } = input;
  fields.title = fields.title.trim();
  if (!fields.title || fields.title.length > 100) throw new RangeError("Enter a name up to 100 characters.");
  if (!minorUnits(fields.amount)) throw new RangeError("Enter an amount greater than zero.");
  assertDate(fields.startDate);
  if (fields.endDate && assertDate(fields.endDate) < fields.startDate) throw new RangeError("Choose an end date on or after the start date.");
  if (!recurrenceIntervals.includes(fields.interval)) throw new RangeError("Choose a repeat interval.");
  return sqlite.transaction(() => {
    if (!db.select().from(accounts).where(and(eq(accounts.id, fields.accountId), eq(accounts.closed, false))).get()) {
      throw new RangeError("Choose an open account.");
    }
    if (id) {
      if (!db.update(recurringCashEntries).set(fields).where(and(eq(recurringCashEntries.id, id),
        eq(recurringCashEntries.accountId, fields.accountId))).run().changes) throw new RangeError("That schedule could not be found.");
      return id;
    }
    const scheduleId = randomUUID();
    db.insert(recurringCashEntries).values({ id: scheduleId, ...fields }).run();
    return scheduleId;
  }).immediate();
}

export function toggleRecurringCash({ db }: BudgetDatabase, id: string, active: boolean) {
  if (!db.update(recurringCashEntries).set({ active }).where(eq(recurringCashEntries.id, id)).run().changes) {
    throw new RangeError("That schedule could not be found.");
  }
}

export function resolveRecurringCash(database: BudgetDatabase, scheduleId: string, date: string, transactionDate?: string) {
  const { db, sqlite } = database;
  const dueDate = assertDate(date);
  return sqlite.transaction(() => {
    const resolution = db.select().from(recurringCashResolutions).where(and(eq(recurringCashResolutions.scheduleId, scheduleId),
      eq(recurringCashResolutions.dueDate, dueDate))).get();
    if (resolution) return resolution.transactionId;
    const schedule = db.select().from(recurringCashEntries).where(eq(recurringCashEntries.id, scheduleId)).get();
    if (!schedule?.active || !recurrenceDates(schedule, dueDate, paydaysThrough(database, schedule, dueDate)).includes(dueDate)) {
      throw new RangeError("This occurrence is no longer scheduled.");
    }
    const transactionId = transactionDate === undefined ? null : saveLedgerEntry(database, {
      accountId: schedule.accountId, date: assertDate(transactionDate), amount: schedule.amount, payeeName: schedule.title,
      categoryId: schedule.categoryId, status: "uncleared", notes: "",
    });
    db.insert(recurringCashResolutions).values({ scheduleId, dueDate, transactionId }).run();
    return transactionId;
  }).immediate();
}
