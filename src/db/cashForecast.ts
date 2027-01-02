import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, isNotNull, isNull, lte } from "drizzle-orm";
import { assertDate, cycleForDate, localDate, shiftDate, shiftMonth } from "../domain/cycleEngine";
import type { ForecastEvent } from "../domain/cashForecast";
import { minorUnits, sumMoney } from "../domain/money";
import { ensureCycleMonths, readSettings, type BudgetDatabase } from ".";
import { accountPickerGroups } from "./accountSidebar";
import { saveLedgerEntry } from "./ledger";
import { scheduledOccurrences } from "./recurrence";
import { accounts, categories, payCycles, payees, plannedCashEntries, recurringCashResolutions, transactions } from "./schema";
import { userError } from "../i18n/errors";

export type LinkableTransaction = { id: string; date: string; amount: number; label: string };

/** Recent transactions in an account that don't already settle a planned or recurring item. */
export function linkableTransactions({ db }: BudgetDatabase, accountId: string, today: string, through: string): LinkableTransaction[] {
  const linkedIds = new Set([
    ...db.select({ id: plannedCashEntries.transactionId }).from(plannedCashEntries).where(isNotNull(plannedCashEntries.transactionId)).all().map(({ id }) => id!),
    ...db.select({ id: recurringCashResolutions.transactionId }).from(recurringCashResolutions).where(isNotNull(recurringCashResolutions.transactionId)).all().map(({ id }) => id!),
  ]);
  return db.select({ transaction: transactions, payee: payees.name }).from(transactions)
    .leftJoin(payees, eq(transactions.payeeId, payees.id))
    .where(and(eq(transactions.accountId, accountId), isNull(transactions.parentTransactionId),
      gte(transactions.date, shiftDate(today, -60)), lte(transactions.date, through)))
    .orderBy(desc(transactions.date), desc(transactions.id)).all()
    .filter(({ transaction }) => !linkedIds.has(transaction.id) && transaction.kind !== "opening_balance")
    .slice(0, 40)
    .map(({ transaction, payee }) => ({
      id: transaction.id, date: transaction.date, amount: transaction.amount, label: payee || transaction.notes || "Transaction",
    }));
}

export function accountForecast(database: BudgetDatabase, accountId?: string, date?: string) {
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const settings = readSettings(database);
    const today = assertDate(date ?? localDate(settings.timeZone));
    const accountGroups = accountPickerGroups(database);
    const account = accountGroups.flatMap(({ accounts }) => accounts).find(({ id }) => id === accountId) ?? accountGroups[0]?.accounts[0];
    if (!account) return { accountGroups, settings, forecast: null };

    let cycle = db.select().from(payCycles).where(and(lte(payCycles.startDate, today), gte(payCycles.endDate, today))).get();
    if (!cycle) {
      const month = cycleForDate(today, settings).nominalMonth;
      const cycles = ensureCycleMonths(database, shiftMonth(month, -1), shiftMonth(month, 1));
      cycle = [...cycles.values()].find(({ startDate, endDate }) => startDate <= today && today <= endDate);
    }
    if (!cycle) throw new Error("No pay cycle covers the forecast date.");

    const ledger = db.select({ transaction: transactions, payee: payees.name }).from(transactions)
      .leftJoin(payees, eq(transactions.payeeId, payees.id))
      .where(and(eq(transactions.accountId, account.id), isNull(transactions.parentTransactionId), lte(transactions.date, cycle.endDate)))
      .orderBy(transactions.date, transactions.id).all();
    const recorded = ledger.filter(({ transaction }) => transaction.date <= today).map(({ transaction }) => transaction);
    const balance = sumMoney(recorded.map(({ amount }) => amount));
    const clearedBalance = sumMoney(recorded.filter(({ status }) => status !== "uncleared").map(({ amount }) => amount));
    const plans = db.select().from(plannedCashEntries)
      .where(and(eq(plannedCashEntries.accountId, account.id), isNull(plannedCashEntries.transactionId)))
      .orderBy(plannedCashEntries.dueDate, plannedCashEntries.title).all();
    const successor = shiftMonth(cycle.nominalMonth, 1);
    const nextCycle = db.select().from(payCycles).where(eq(payCycles.nominalMonth, successor)).get()
      ?? ensureCycleMonths(database, successor, successor).get(successor);
    const recurring = scheduledOccurrences(database, account.id, nextCycle?.endDate ?? cycle.endDate);
    const events: ForecastEvent[] = [
      ...ledger.filter(({ transaction }) => transaction.date > today).map(({ transaction, payee }) => ({
        id: `ledger:${transaction.id}`, date: transaction.date, label: payee || transaction.notes || "Dated ledger entry", amount: transaction.amount,
      })),
      ...plans.filter(({ dueDate }) => dueDate <= cycle.endDate).map(({ id, title, dueDate, amount }) => ({
        id: `plan:${id}`, label: title, date: dueDate < today ? today : dueDate, amount,
      })),
      ...recurring.occurrences.filter(({ dueDate }) => dueDate <= cycle.endDate).map(({ scheduleId, dueDate, title, amount }) => ({
        id: `recurring:${scheduleId}:${dueDate}`, label: title, date: dueDate < today ? today : dueDate, amount,
      })),
    ];
    const categoryList = db.select({ id: categories.id, name: categories.name, isIncome: categories.isIncome }).from(categories)
      .where(eq(categories.hidden, false)).orderBy(categories.name).all();
    const linkable = linkableTransactions(database, account.id, today, cycle.endDate);
    return { accountGroups, settings, forecast: { account, cycle, today, balance, clearedBalance, events, plans, recurring, categoryList, linkableTransactions: linkable } };
  }).immediate();
}

export function saveCashPlan({ db, sqlite }: BudgetDatabase, input: {
  id?: string; accountId: string; title: string; dueDate: string; dueDateEnd?: string | null; amount: number; categoryId: string | null;
}) {
  const title = input.title.trim();
  if (!title || title.length > 100) throw userError("errors.forecast.nameLength");
  const dueDate = assertDate(input.dueDate);
  const dueDateEnd = input.dueDateEnd ? assertDate(input.dueDateEnd) : null;
  if (dueDateEnd && dueDateEnd < dueDate) throw userError("errors.forecast.latestDate");
  const amount = minorUnits(input.amount);
  if (!amount) throw userError("errors.money.positive");
  return sqlite.transaction(() => {
    const account = db.select().from(accounts).where(eq(accounts.id, input.accountId)).get();
    if (!account || account.closed) throw userError("errors.account.chooseOpen");
    const values = { accountId: account.id, title, dueDate, dueDateEnd, amount, categoryId: input.categoryId };
    if (input.id) {
      const result = db.update(plannedCashEntries).set(values)
        .where(and(eq(plannedCashEntries.id, input.id), isNull(plannedCashEntries.transactionId))).run();
      if (!result.changes) throw userError("errors.forecast.planNoEdit");
      return input.id;
    }
    const id = randomUUID();
    db.insert(plannedCashEntries).values({ id, ...values }).run();
    return id;
  }).immediate();
}

export function removeCashPlan({ db }: BudgetDatabase, id: string) {
  const result = db.delete(plannedCashEntries).where(and(eq(plannedCashEntries.id, id), isNull(plannedCashEntries.transactionId))).run();
  if (!result.changes) throw userError("errors.forecast.planNoRemove");
}

export function recordCashPlan(
  database: BudgetDatabase,
  id: string,
  date: string,
  actualMagnitude?: number,
  existingTransactionId?: string,
) {
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const plan = db.select().from(plannedCashEntries).where(eq(plannedCashEntries.id, id)).get();
    if (!plan) throw userError("errors.forecast.plannedNotFound");
    if (plan.transactionId) return plan.transactionId;
    if (existingTransactionId) {
      const existing = db.select().from(transactions).where(eq(transactions.id, existingTransactionId)).get();
      if (!existing || existing.accountId !== plan.accountId || existing.parentTransactionId) {
        throw userError("errors.forecast.chooseAccountTransaction");
      }
      const alreadyLinked = db.select({ id: plannedCashEntries.id }).from(plannedCashEntries)
        .where(eq(plannedCashEntries.transactionId, existingTransactionId)).get()
        ?? db.select({ id: recurringCashResolutions.transactionId }).from(recurringCashResolutions)
          .where(eq(recurringCashResolutions.transactionId, existingTransactionId)).get();
      if (alreadyLinked) throw userError("errors.forecast.alreadyLinked");
      db.update(plannedCashEntries).set({ transactionId: existingTransactionId }).where(eq(plannedCashEntries.id, id)).run();
      return existingTransactionId;
    }
    let amount = plan.amount;
    if (actualMagnitude !== undefined) {
      const magnitude = minorUnits(actualMagnitude);
      if (magnitude <= 0) throw userError("errors.money.positive");
      amount = plan.amount < 0 ? -magnitude : magnitude;
    }
    const transactionId = saveLedgerEntry(database, { accountId: plan.accountId, date, amount,
      payeeName: plan.title, categoryId: plan.categoryId, notes: "", status: "uncleared", useBackupAccount: true });
    db.update(plannedCashEntries).set({ transactionId }).where(eq(plannedCashEntries.id, id)).run();
    return transactionId;
  }).immediate();
}
