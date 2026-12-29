import { and, between, eq, inArray, isNull } from "drizzle-orm";
import { shiftDate } from "../domain/cycleEngine";
import type { BudgetDatabase } from ".";
import { categories, payees, transactions } from "./schema";

export type SimilarEntry = { id: string; date: string; amount: number; payee: string; notes: string; categories: string[] };

/** A card payment can be dated a few days after the purchase. */
const daysApart = 3;
const mostShown = 3;

/** Purchases and income that may be the same as a new one: same account and amount, a few days apart at most. Closest first. */
export function similarEntries({ db }: BudgetDatabase, { accountId, date, amount }: { accountId: string; date: string; amount: number }): SimilarEntry[] {
  const apart = (other: string) => Math.abs(Date.parse(other) - Date.parse(date));
  const found = db.select({ id: transactions.id, date: transactions.date, amount: transactions.amount, notes: transactions.notes,
    payee: payees.name, category: categories.name, isSplit: transactions.isSplitParent }).from(transactions)
    .leftJoin(payees, eq(payees.id, transactions.payeeId)).leftJoin(categories, eq(categories.id, transactions.categoryId))
    .where(and(eq(transactions.accountId, accountId), eq(transactions.amount, amount), eq(transactions.kind, "regular"),
      isNull(transactions.parentTransactionId), between(transactions.date, shiftDate(date, -daysApart), shiftDate(date, daysApart)))).all()
    .sort((a, b) => apart(a.date) - apart(b.date) || b.date.localeCompare(a.date)).slice(0, mostShown);
  const splits = found.filter(({ isSplit }) => isSplit).map(({ id }) => id);
  const parts = splits.length ? db.select({ parent: transactions.parentTransactionId, category: categories.name }).from(transactions)
    .innerJoin(categories, eq(categories.id, transactions.categoryId)).where(inArray(transactions.parentTransactionId, splits)).all() : [];
  return found.map(({ isSplit, category, payee, ...entry }) => ({
    ...entry,
    payee: payee ?? "",
    categories: isSplit ? [...new Set(parts.filter(({ parent }) => parent === entry.id).map((part) => part.category))] : category ? [category] : [],
  }));
}
