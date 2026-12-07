import { randomUUID } from "node:crypto";
import { eq, inArray, isNull, or } from "drizzle-orm";
import { assertDate } from "../domain/cycleEngine";
import { minorUnits, sumMoney } from "../domain/money";
import { ensureCycleDates, type BudgetDatabase } from ".";
import { assertReconciliationsUnaffected } from "./reconciliation";
import {
  accounts, categories, categoryGroups, payeeRules, payees, plannedCashEntries,
  recurringCashResolutions, statementMatches, transactionStatuses, transactions,
  utangPayments, utangRecords,
} from "./schema";

type Status = (typeof transactionStatuses)[number];
type Split = { amount: number; categoryId: string | null; notes: string };
type EntryInput = {
  id?: string; accountId: string; date: string; amount: number; payeeName?: string; categoryId?: string | null;
  notes: string; status: Status; transferAccountId?: string; splits?: Split[];
};
type AccountingFields = Pick<typeof transactions.$inferSelect, "accountId" | "date" | "amount" | "status">;

function assertLedgerChangeAllowed(database: BudgetDatabase, previous: (AccountingFields & { id: string }) | undefined, next: AccountingFields) {
  const identityChanged = !previous || previous.accountId !== next.accountId || previous.date !== next.date || previous.amount !== next.amount;
  if (previous && identityChanged && database.db.select({ id: statementMatches.transactionId }).from(statementMatches)
    .where(eq(statementMatches.transactionId, previous.id)).get()) {
    throw new RangeError("This transaction is matched to a bank statement. You can edit its notes or category.");
  }
  if (identityChanged || previous?.status !== next.status) {
    assertReconciliationsUnaffected(database, previous ? [previous, next] : [next]);
  }
}

function regularPayee({ db }: BudgetDatabase, name?: string) {
  const label = name?.trim();
  if (!label) return null;
  const existing = db.select().from(payees).all().find((row) => !row.transferAccountId && row.name.toLowerCase() === label.toLowerCase());
  if (existing) return existing.id;
  const id = randomUUID();
  db.insert(payees).values({ id, name: label }).run();
  return id;
}

export function createLedgerAccount(database: BudgetDatabase, account: Pick<typeof accounts.$inferInsert, "name" | "type" | "onBudget">,
  opening?: { date: string; amount: number }) {
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const id = randomUUID();
    db.insert(accounts).values({ ...account, id }).run();
    if (opening && minorUnits(opening.amount) !== 0) {
      ensureCycleDates(database, opening.date);
      db.insert(transactions).values({ ...opening, id: randomUUID(), accountId: id, kind: "opening_balance" }).run();
    }
    return id;
  }).immediate();
}

export function saveLedgerEntry(database: BudgetDatabase, input: EntryInput) {
  const { db, sqlite } = database;
  assertDate(input.date);
  minorUnits(input.amount);
  if (!transactionStatuses.includes(input.status)) throw new RangeError("Choose a transaction status.");
  return sqlite.transaction(() => {
    const previous = input.id ? db.select().from(transactions).where(eq(transactions.id, input.id)).get() : undefined;
    if (input.id && !previous) throw new RangeError("The transaction was not found.");
    if (previous?.kind === "utang" || previous?.parentTransactionId) throw new RangeError("Open the parent entry or loan to edit it.");
    const accountList = db.select().from(accounts).all();
    const account = accountList.find(({ id }) => id === input.accountId);
    const counterpart = previous?.transferTransactionId ? db.select().from(transactions).where(eq(transactions.id, previous.transferTransactionId)).get() : undefined;
    const target = accountList.find(({ id }) => id === input.transferAccountId);
    const children = previous?.isSplitParent ? db.select().from(transactions).where(eq(transactions.parentTransactionId, previous.id)).all() : [];
    if (!account || (account.closed && account.id !== previous?.accountId)) throw new RangeError("Choose an open account.");
    if (input.transferAccountId && (!target || target.id === account.id || (target.closed && target.id !== counterpart?.accountId))) {
      throw new RangeError("Choose a different open destination account.");
    }
    if (input.transferAccountId && input.splits?.length) throw new RangeError("Choose transfers or split categories for this entry.");
    if (previous?.kind === "opening_balance" && (target || input.splits?.length)) {
      throw new RangeError("An opening balance must stay a single account entry.");
    }
    assertLedgerChangeAllowed(database, previous, input);
    ensureCycleDates(database, input.date);
    const id = previous?.id ?? randomUUID();
    const patch = { date: input.date, notes: input.notes, status: input.status };

    // Imported splits that contain transfers retain the original link structure.
    if (children.some(({ kind }) => kind === "transfer") || counterpart?.parentTransactionId) {
      if (input.amount !== previous?.amount || input.accountId !== previous.accountId || input.date !== previous.date) {
        throw new RangeError("You can edit the notes and clearance of an imported split transfer.");
      }
      db.update(transactions).set({ notes: input.notes, status: input.status }).where(eq(transactions.id, id)).run();
      return id;
    }

    if (previous?.kind === "transfer" && !target) throw new RangeError("Choose the destination account to edit this transfer.");
    if (target) {
      if (!input.amount) throw new RangeError("Enter a nonzero transfer amount.");
      const linkedId = counterpart?.id ?? randomUUID();
      const originalBudgetSide = accountList.find(({ id }) => id === previous?.accountId)?.onBudget ? previous : counterpart;
      const categoryId = input.categoryId === undefined ? originalBudgetSide?.categoryId ?? null : input.categoryId;
      const primary = { ...patch, id, accountId: account.id, amount: input.amount, kind: "transfer" as const,
        categoryId: account.onBudget && !target.onBudget ? categoryId : null,
        payeeId: null, isSplitParent: false };
      const linked = { ...patch, id: linkedId, accountId: target.id, amount: -input.amount, kind: "transfer" as const,
        categoryId: target.onBudget && !account.onBudget ? categoryId : null,
        payeeId: null, transferTransactionId: id,
        status: counterpart?.status ?? input.status };
      assertLedgerChangeAllowed(database, counterpart, linked);
      for (const child of children) db.delete(transactions).where(eq(transactions.id, child.id)).run();
      db.insert(transactions).values(primary).onConflictDoUpdate({ target: transactions.id, set: primary }).run();
      db.insert(transactions).values(linked).onConflictDoUpdate({ target: transactions.id, set: linked }).run();
      db.update(transactions).set({ transferTransactionId: linkedId }).where(eq(transactions.id, id)).run();
      return id;
    }

    const splits = input.splits ?? [];
    if (splits.length === 1 || (splits.length > 0 && sumMoney(splits.map(({ amount }) => amount)) !== input.amount)) {
      throw new RangeError("Enter at least two splits whose amounts add up to the transaction total.");
    }
    const payeeId = regularPayee(database, input.payeeName);
    const rule = payeeId && db.select().from(payeeRules).where(eq(payeeRules.payeeId, payeeId)).get();
    const categoryId = splits.length ? null : input.categoryId === undefined ? (rule ? rule.categoryId : null) : input.categoryId;
    const values = { ...patch, id, accountId: account.id, amount: input.amount, categoryId, payeeId,
      kind: previous?.kind ?? "regular" as const, isSplitParent: splits.length > 0 };
    db.insert(transactions).values(values).onConflictDoUpdate({ target: transactions.id, set: values }).run();
    splits.forEach((split, index) => {
      const child = { ...patch, ...split, id: children[index]?.id ?? randomUUID(), payeeId,
        accountId: account.id, parentTransactionId: id };
      db.insert(transactions).values(child).onConflictDoUpdate({ target: transactions.id, set: child }).run();
    });
    for (const child of children.slice(splits.length)) db.delete(transactions).where(eq(transactions.id, child.id)).run();
    return id;
  }).immediate();
}

export function ledgerAccounts({ db }: BudgetDatabase, roots?: Pick<typeof transactions.$inferSelect, "accountId" | "amount">[]) {
  const accountList = db.select().from(accounts).orderBy(accounts.sortOrder, accounts.name).all();
  const amounts = roots ?? db.select({ accountId: transactions.accountId, amount: transactions.amount }).from(transactions)
    .where(isNull(transactions.parentTransactionId)).orderBy(transactions.date, transactions.id).all();
  const balances = new Map<string, number>();
  for (const { accountId, amount } of amounts) balances.set(accountId, sumMoney([balances.get(accountId) ?? 0, amount]));
  return accountList.map((account) => ({ ...account, balance: balances.get(account.id) ?? 0 }));
}

export function toggleLedgerStatus(database: BudgetDatabase, id: string): "uncleared" | "cleared" {
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const row = db.select().from(transactions).where(eq(transactions.id, id)).get();
    if (!row) throw new RangeError("The transaction was not found.");
    if (row.parentTransactionId) throw new RangeError("Toggle the parent split transaction instead.");
    if (row.status === "reconciled") throw new RangeError("Reconciled transactions cannot be toggled.");
    const nextStatus = row.status === "cleared" ? "uncleared" : "cleared";
    assertReconciliationsUnaffected(database, [row, { ...row, status: nextStatus }]);
    db.update(transactions).set({ status: nextStatus })
      .where(or(eq(transactions.id, row.id), eq(transactions.parentTransactionId, row.id))).run();
    return nextStatus;
  }).immediate();
}

export function deleteLedgerEntry(database: BudgetDatabase, id: string) {
  const { db, sqlite } = database;
  sqlite.transaction(() => {
    const row = db.select().from(transactions).where(eq(transactions.id, id)).get();
    if (!row) throw new RangeError("The transaction was not found.");
    if (row.parentTransactionId) throw new RangeError("Delete the parent split transaction instead.");
    if (row.kind === "utang") throw new RangeError("Manage loan transactions on the Utang page.");
    const utangLink = db.select({ id: utangRecords.id }).from(utangRecords).where(eq(utangRecords.transactionId, row.id)).get()
      ?? db.select({ id: utangPayments.id }).from(utangPayments).where(eq(utangPayments.transactionId, row.id)).get();
    if (utangLink) throw new RangeError("Manage loan transactions on the Utang page.");

    const children = row.isSplitParent ? db.select().from(transactions).where(eq(transactions.parentTransactionId, row.id)).all() : [];
    const counterpart = row.transferTransactionId
      ? db.select().from(transactions).where(eq(transactions.id, row.transferTransactionId)).get()
      : undefined;
    if (children.some(({ kind }) => kind === "transfer") || counterpart?.parentTransactionId) {
      throw new RangeError("Imported split transfers cannot be deleted here.");
    }
    if (row.status === "reconciled" || counterpart?.status === "reconciled") {
      throw new RangeError("Reconciled transactions cannot be deleted.");
    }

    const idsToDelete = [row.id, ...children.map((child) => child.id), ...(counterpart ? [counterpart.id] : [])];
    if (db.select({ id: statementMatches.transactionId }).from(statementMatches).where(inArray(statementMatches.transactionId, idsToDelete)).get()) {
      throw new RangeError("This transaction is matched to a bank statement and cannot be deleted.");
    }
    assertReconciliationsUnaffected(database, counterpart ? [row, counterpart] : [row]);

    db.update(plannedCashEntries).set({ transactionId: null }).where(inArray(plannedCashEntries.transactionId, idsToDelete)).run();
    db.delete(recurringCashResolutions).where(inArray(recurringCashResolutions.transactionId, idsToDelete)).run();

    if (counterpart) {
      db.update(transactions).set({ transferTransactionId: null }).where(inArray(transactions.id, [row.id, counterpart.id])).run();
      db.delete(transactions).where(inArray(transactions.id, [row.id, counterpart.id])).run();
    } else {
      db.delete(transactions).where(eq(transactions.id, row.id)).run();
    }
  }).immediate();
}

export function ledgerPayeesAndCategories({ db }: BudgetDatabase) {
  const rules = db.select().from(payeeRules).all();
  return {
    payees: db.select().from(payees).orderBy(payees.name).all(),
    categories: db.select().from(categories).orderBy(categories.sortOrder, categories.name).all(),
    categoryGroups: db.select().from(categoryGroups).orderBy(categoryGroups.isIncome, categoryGroups.sortOrder, categoryGroups.name).all(),
    payeeRules: Object.fromEntries(rules.map(({ payeeId, categoryId }) => [payeeId, categoryId])),
  };
}

export function ledgerWorkspace(database: BudgetDatabase) {
  const entries = database.db.select().from(transactions).orderBy(transactions.date, transactions.id).all();
  return { accounts: ledgerAccounts(database, entries.filter(({ parentTransactionId }) => !parentTransactionId)), entries,
    ...ledgerPayeesAndCategories(database) };
}
