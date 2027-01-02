import { and, eq, isNull, ne } from "drizzle-orm";
import { sumMoney } from "../domain/money";
import type { BudgetDatabase } from ".";
import { accountReconciliations, accounts, payees, plannedCashEntries, recurringCashEntries, statementMatches, transactions, utangAccountLinks } from "./schema";
import { canBackUp } from "../domain/backupAccount";
import { userError } from "../i18n/errors";

function findAccount({ db }: BudgetDatabase, id: string) {
  const account = db.select().from(accounts).where(eq(accounts.id, id)).get();
  if (!account) throw userError("errors.account.notFound");
  return account;
}

/** Two accounts with one name can't be told apart in the account lists. */
export function assertAccountNameFree({ db }: BudgetDatabase, name: string) {
  const wanted = name.trim().toLowerCase();
  if (db.select({ name: accounts.name }).from(accounts).all().some((account) => account.name.trim().toLowerCase() === wanted)) {
    throw userError("errors.account.nameTaken");
  }
}

const beyondOpening = ne(transactions.kind, "opening_balance");

/** Accounts with entries other than an opening balance. Their budget scope is fixed, since changing it would rewrite past cycles. */
export function accountsWithActivity({ db }: BudgetDatabase) {
  return new Set(db.selectDistinct({ id: transactions.accountId }).from(transactions).where(beyondOpening).all().map(({ id }) => id));
}

export function updateAccount(database: BudgetDatabase, input: Pick<typeof accounts.$inferSelect, "id" | "name" | "type"> & { onBudget?: boolean; backupAccountId?: string | null }) {
  const { db, sqlite } = database;
  const name = input.name.trim();
  if (!name) throw userError("errors.account.nameRequired");
  sqlite.transaction(() => {
    const account = findAccount(database, input.id);
    // Imported accounts may already share a name, so only a changed name is checked.
    if (name.toLowerCase() !== account.name.trim().toLowerCase()) assertAccountNameFree(database, name);
    const onBudget = input.onBudget ?? account.onBudget;
    if (onBudget !== account.onBudget && accountsWithActivity(database).has(account.id)) throw userError("errors.account.scopeLocked");
    let backupAccountId = input.backupAccountId === undefined ? account.backupAccountId : input.backupAccountId;
    if (backupAccountId) {
      const backup = db.select().from(accounts).where(eq(accounts.id, backupAccountId)).get();
      const usable = backup && canBackUp(backup, { id: account.id, onBudget, type: input.type });
      if (!usable && input.backupAccountId && input.backupAccountId !== account.backupAccountId) throw userError("errors.account.backup");
      if (!usable) backupAccountId = null;
    }
    db.update(accounts).set({ name, type: input.type, onBudget, backupAccountId }).where(eq(accounts.id, account.id)).run();
  }).immediate();
}

export function setAccountClosed(database: BudgetDatabase, id: string, closed: boolean) {
  const { db, sqlite } = database;
  sqlite.transaction(() => {
    const account = findAccount(database, id);
    if (closed) {
      const amounts = db.select({ amount: transactions.amount }).from(transactions)
        .where(and(eq(transactions.accountId, id), isNull(transactions.parentTransactionId))).all();
      if (sumMoney(amounts.map(({ amount }) => amount)) !== 0) throw userError("errors.account.closeBalance");
      const scheduled = db.select({ id: recurringCashEntries.id }).from(recurringCashEntries)
        .where(and(eq(recurringCashEntries.accountId, id), eq(recurringCashEntries.active, true))).get()
        ?? db.select({ id: plannedCashEntries.id }).from(plannedCashEntries)
          .where(and(eq(plannedCashEntries.accountId, id), isNull(plannedCashEntries.transactionId))).get();
      if (scheduled) throw userError("errors.account.closeScheduled");
    }
    db.update(accounts).set({ closed }).where(eq(accounts.id, account.id)).run();
    if (closed) db.update(accounts).set({ backupAccountId: null }).where(eq(accounts.backupAccountId, account.id)).run();
  }).immediate();
}

/** Removes an account that was never used. Its opening balance goes with it. */
export function deleteAccount(database: BudgetDatabase, id: string) {
  const { db, sqlite } = database;
  sqlite.transaction(() => {
    findAccount(database, id);
    const inUse = db.select({ id: transactions.id }).from(transactions).where(and(eq(transactions.accountId, id), beyondOpening)).get()
      ?? db.select({ id: accountReconciliations.accountId }).from(accountReconciliations).where(eq(accountReconciliations.accountId, id)).get()
      ?? db.select({ id: statementMatches.accountId }).from(statementMatches).where(eq(statementMatches.accountId, id)).get()
      ?? db.select({ id: plannedCashEntries.id }).from(plannedCashEntries).where(eq(plannedCashEntries.accountId, id)).get()
      ?? db.select({ id: recurringCashEntries.id }).from(recurringCashEntries).where(eq(recurringCashEntries.accountId, id)).get()
      ?? db.select({ id: utangAccountLinks.accountId }).from(utangAccountLinks).where(eq(utangAccountLinks.accountId, id)).get()
      ?? db.select({ id: payees.id }).from(payees).where(eq(payees.transferAccountId, id)).get();
    if (inUse) throw userError("errors.account.inUse");
    db.delete(transactions).where(eq(transactions.accountId, id)).run();
    db.delete(accounts).where(eq(accounts.id, id)).run();
  }).immediate();
}
