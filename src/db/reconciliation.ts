import { eq, and, gte, isNull, lte, max, ne, or } from "drizzle-orm";
import { assertDate, localDate } from "../domain/cycleEngine";
import { statementBalance } from "../domain/ledgerBalance";
import { minorUnits } from "../domain/money";
import { readSettings, type BudgetDatabase } from ".";
import { accountReconciliations, accounts, transactions } from "./schema";

export function lastReconciledDates({ db }: BudgetDatabase) {
  const rows = db.select({ accountId: accountReconciliations.accountId, date: max(accountReconciliations.statementDate) })
    .from(accountReconciliations).groupBy(accountReconciliations.accountId).all();
  return Object.fromEntries(rows.map(({ accountId, date }) => [accountId, date]));
}

type ReconciliationEntry = Pick<typeof transactions.$inferSelect, "accountId" | "date" | "status">;

export function assertReconciliationsUnaffected({ db }: BudgetDatabase, entries: readonly ReconciliationEntry[], statementBeingSaved?: string) {
  const earliestByAccount = new Map<string, string>();
  for (const { accountId, date, status } of entries) {
    if (status !== "reconciled") continue;
    const earliest = earliestByAccount.get(accountId);
    if (!earliest || date < earliest) earliestByAccount.set(accountId, date);
  }
  for (const [accountId, date] of earliestByAccount) {
    const affected = db.select({ date: accountReconciliations.statementDate }).from(accountReconciliations)
      .where(and(eq(accountReconciliations.accountId, accountId), gte(accountReconciliations.statementDate, date),
        statementBeingSaved === undefined ? undefined : ne(accountReconciliations.statementDate, statementBeingSaved))).get();
    if (affected) throw new RangeError(`This change would affect the saved reconciliation through ${affected.date}.`);
  }
}

export function reconcileAccount(database: BudgetDatabase, input: {
  accountId: string; date: string; balance: number; clearedIds: readonly string[]; uncheckedIds?: readonly string[];
}, today = localDate(readSettings(database).timeZone)) {
  const { db, sqlite } = database;
  const date = assertDate(input.date);
  if (date > today) throw new RangeError("Choose today or an earlier statement date.");
  const balance = minorUnits(input.balance);
  const checked = new Set(input.clearedIds);
  const unchecked = new Set(input.uncheckedIds);

  return sqlite.transaction(() => {
    if (!db.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, input.accountId)).get()) {
      throw new RangeError("Choose an account to reconcile.");
    }
    const entries = db.select().from(transactions).where(and(eq(transactions.accountId, input.accountId),
      lte(transactions.date, date), isNull(transactions.parentTransactionId))).all();
    const eligible = new Set(entries.map(({ id }) => id));
    const changed = [...checked, ...unchecked].some((id) => !eligible.has(id)) || entries.some(({ id, status }) =>
      (unchecked.has(id) && (checked.has(id) || status === "reconciled"))
      || (status === "cleared" && !unchecked.has(id) && !checked.has(id)));
    if (changed) throw new RangeError("Some transactions changed. Reopen reconciliation and check them again.");
    if (statementBalance(entries, date, checked) !== balance) throw new RangeError("The cleared total must match the statement balance.");
    const newlyReconciled = entries.filter(({ id, status }) => checked.has(id) && status !== "reconciled");
    assertReconciliationsUnaffected(database, newlyReconciled.map((entry) => ({ ...entry, status: "reconciled" })), date);

    for (const entry of entries) {
      if (entry.status === "reconciled") continue;
      const status = checked.has(entry.id) ? "reconciled" : "uncleared";
      if (entry.status === status) continue;
      db.update(transactions).set({ status }).where(and(eq(transactions.accountId, input.accountId),
        or(eq(transactions.id, entry.id), eq(transactions.parentTransactionId, entry.id)))).run();
    }
    db.insert(accountReconciliations).values({ accountId: input.accountId, statementDate: date, statementBalance: balance })
      .onConflictDoUpdate({ target: [accountReconciliations.accountId, accountReconciliations.statementDate],
        set: { statementBalance: balance } }).run();
  }).immediate();
}
