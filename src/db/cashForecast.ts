import { randomUUID } from "node:crypto";
import { and, eq, gte, isNull, lte } from "drizzle-orm";
import { assertDate, cycleForDate, localDate, shiftMonth } from "../domain/cycleEngine";
import type { ForecastEvent } from "../domain/cashForecast";
import { minorUnits, sumMoney } from "../domain/money";
import { ensureCycleMonths, readSettings, type BudgetDatabase } from ".";
import { saveLedgerEntry } from "./ledger";
import { scheduledOccurrences } from "./recurrence";
import { accounts, categories, payCycles, payees, plannedCashEntries, transactions } from "./schema";

export function accountForecast(database: BudgetDatabase, accountId?: string, date?: string) {
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const settings = readSettings(database);
    const today = assertDate(date ?? localDate(settings.timeZone));
    const accountList = db.select({ id: accounts.id, name: accounts.name }).from(accounts).where(eq(accounts.closed, false))
      .orderBy(accounts.sortOrder, accounts.name).all();
    const account = accountList.find(({ id }) => id === accountId) ?? accountList[0];
    if (!account) return { accountList, settings, forecast: null };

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
    return { accountList, settings, forecast: { account, cycle, today, balance, clearedBalance, events, plans, recurring, categoryList } };
  }).immediate();
}

export function saveCashPlan({ db, sqlite }: BudgetDatabase, input: {
  id?: string; accountId: string; title: string; dueDate: string; amount: number; categoryId: string | null;
}) {
  const title = input.title.trim();
  if (!title || title.length > 100) throw new RangeError("Enter a name up to 100 characters.");
  const dueDate = assertDate(input.dueDate);
  const amount = minorUnits(input.amount);
  if (!amount) throw new RangeError("Enter an amount greater than zero.");
  return sqlite.transaction(() => {
    const account = db.select().from(accounts).where(eq(accounts.id, input.accountId)).get();
    if (!account || account.closed) throw new RangeError("Choose an open account.");
    const values = { accountId: account.id, title, dueDate, amount, categoryId: input.categoryId };
    if (input.id) {
      const result = db.update(plannedCashEntries).set(values)
        .where(and(eq(plannedCashEntries.id, input.id), isNull(plannedCashEntries.transactionId))).run();
      if (!result.changes) throw new RangeError("The plan is no longer available to edit.");
      return input.id;
    }
    const id = randomUUID();
    db.insert(plannedCashEntries).values({ id, ...values }).run();
    return id;
  }).immediate();
}

export function removeCashPlan({ db }: BudgetDatabase, id: string) {
  const result = db.delete(plannedCashEntries).where(and(eq(plannedCashEntries.id, id), isNull(plannedCashEntries.transactionId))).run();
  if (!result.changes) throw new RangeError("The plan is no longer available to remove.");
}

export function recordCashPlan(database: BudgetDatabase, id: string, date: string) {
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const plan = db.select().from(plannedCashEntries).where(eq(plannedCashEntries.id, id)).get();
    if (!plan) throw new RangeError("That planned item could not be found.");
    if (plan.transactionId) return plan.transactionId;
    const transactionId = saveLedgerEntry(database, { accountId: plan.accountId, date, amount: plan.amount,
      payeeName: plan.title, categoryId: plan.categoryId, notes: "", status: "uncleared" });
    db.update(plannedCashEntries).set({ transactionId }).where(eq(plannedCashEntries.id, id)).run();
    return transactionId;
  }).immediate();
}
