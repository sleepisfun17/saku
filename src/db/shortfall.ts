import { randomUUID } from "node:crypto";
import { and, eq, isNull, notInArray, sum } from "drizzle-orm";
import { canBackUp } from "../domain/backupAccount";
import { localDate } from "../domain/cycleEngine";
import { minorUnits, sumMoney } from "../domain/money";
import { readSettings, type BudgetDatabase } from ".";
import { accounts, transactions } from "./schema";

/** How a payment is shared out. `enough` is false when the backup account can't pay `rest` either. */
export type Shortfall = { own: number; rest: number; enough: boolean; backup: { id: string; name: string; balance: number } };
type Payment = { id?: string; accountId: string; date: string; amount: number };

/** What is left to spend on a day. Later days up to today count too: money that has already left can't pay for an older entry. */
function available({ db }: BudgetDatabase, accountId: string, date: string, today: string, except: string[]) {
  const days = db.select({ date: transactions.date, amount: sum(transactions.amount).mapWith(Number) }).from(transactions)
    .where(and(eq(transactions.accountId, accountId), isNull(transactions.parentTransactionId), notInArray(transactions.id, except)))
    .groupBy(transactions.date).orderBy(transactions.date).all();
  let balance = sumMoney(days.filter((day) => day.date <= date).map(({ amount }) => minorUnits(amount)));
  let lowest = balance;
  for (const day of days) {
    if (day.date <= date || day.date > today) continue;
    balance = sumMoney([balance, minorUnits(day.amount)]);
    lowest = Math.min(lowest, balance);
  }
  return lowest;
}

/** The transfer Saku added for a payment, with its other side. */
export function coverOf({ db }: BudgetDatabase, paymentId: string) {
  const cover = db.select().from(transactions).where(eq(transactions.coversTransactionId, paymentId)).get();
  const other = cover?.transferTransactionId ? db.select().from(transactions).where(eq(transactions.id, cover.transferTransactionId)).get() : undefined;
  return cover && other ? { cover, other } : undefined;
}

/** What a payment needs from the backup account, or null when its own account can pay or has no backup. */
export function findShortfall(database: BudgetDatabase, { id, accountId, date, amount }: Payment): Shortfall | null {
  const { db } = database;
  if (amount >= 0) return null;
  const account = db.select().from(accounts).where(eq(accounts.id, accountId)).get();
  const current = id ? coverOf(database, id) : undefined;
  // A transfer that is already there keeps its source, even after the setting was turned off.
  const backupId = current && current.cover.accountId === accountId ? current.other.accountId : account?.backupAccountId;
  const backup = backupId ? db.select().from(accounts).where(eq(accounts.id, backupId)).get() : undefined;
  if (!account || !backup || !canBackUp(backup, account)) return null;

  const today = localDate(readSettings(database).timeZone);
  const except = [id, current?.cover.id, current?.other.id].filter((value) => value !== undefined);
  const payment = -amount;
  const own = Math.min(payment, Math.max(0, available(database, account.id, date, today, except)));
  const rest = sumMoney([payment, -own]);
  if (!rest) return null;
  const balance = available(database, backup.id, date, today, except);
  return { own, rest, enough: balance >= rest, backup: { id: backup.id, name: backup.name, balance } };
}

/** Sorts just before its payment on the same day, so the running balance doesn't dip below zero in between. */
const coverId = (paymentId: string) => `${paymentId.slice(0, -1)}!${paymentId.slice(-1)}`;

/** The two sides of the transfer a payment needs, or null when it needs none. */
export function plannedCover(database: BudgetDatabase, payment: typeof transactions.$inferSelect) {
  const shortfall = payment.kind === "regular" ? findShortfall(database, payment) : null;
  if (!shortfall?.enough) return null;
  const current = coverOf(database, payment.id);
  const ids = { cover: current?.cover.id ?? coverId(payment.id), other: current?.other.id ?? randomUUID() };
  const shared = { date: payment.date, kind: "transfer" as const, categoryId: null, payeeId: null };
  return {
    cover: { ...shared, id: ids.cover, accountId: payment.accountId, amount: shortfall.rest, coversTransactionId: payment.id,
      status: current?.cover.status ?? (payment.status === "cleared" ? "cleared" as const : "uncleared" as const) },
    other: { ...shared, id: ids.other, accountId: shortfall.backup.id, amount: -shortfall.rest, transferTransactionId: ids.cover,
      status: current?.other.status ?? "uncleared" as const },
  };
}
