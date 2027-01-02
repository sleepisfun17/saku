import { randomUUID } from "node:crypto";
import { eq, inArray, isNull, or, sum } from "drizzle-orm";
import { assertDate } from "../domain/cycleEngine";
import { minorUnits, sumMoney } from "../domain/money";
import { assertAccountNameFree } from "./accounts";
import { ensureCycleDates, type BudgetDatabase } from ".";
import { assertReconciliationsUnaffected } from "./reconciliation";
import {
  accounts, categories, categoryGroups, payeeRules, payees, plannedCashEntries,
  recurringCashResolutions, statementMatches, transactionStatuses, transactions,
  utangPayments, utangRecords,
} from "./schema";
import { coverOf, plannedCover } from "./shortfall";
import { userError } from "../i18n/errors";

type Status = (typeof transactionStatuses)[number];
type Split = { amount: number; categoryId: string | null; notes: string };
type EntryInput = {
  id?: string; accountId: string; date: string; amount: number; payeeName?: string; categoryId?: string | null;
  notes: string; status: Status; transferAccountId?: string; splits?: Split[];
  /** Set for typed entries. Imports may carry rows of zero. */
  requireAmount?: boolean;
  /** Identifies an entry created by another app. Left out, an edit keeps the saved ID. */
  externalId?: string;
  /** Takes what the account is short of from its backup account. Left out for rows copied from a statement or another app, which bring their own transfers. */
  useBackupAccount?: boolean;
};
type AccountingFields = Pick<typeof transactions.$inferSelect, "accountId" | "date" | "amount" | "status">;

export function assertLedgerChangeAllowed(database: BudgetDatabase, previous: (AccountingFields & { id: string }) | undefined, next: AccountingFields) {
  const identityChanged = !previous || previous.accountId !== next.accountId || previous.date !== next.date || previous.amount !== next.amount;
  if (previous && identityChanged && database.db.select({ id: statementMatches.transactionId }).from(statementMatches)
    .where(eq(statementMatches.transactionId, previous.id)).get()) {
    throw userError("errors.ledger.matchedEdit");
  }
  if (identityChanged || previous?.status !== next.status) {
    assertReconciliationsUnaffected(database, previous ? [previous, next] : [next]);
  }
}

/** Adds, corrects, or removes the transfer from the backup account after a payment was saved. */
function saveCover(database: BudgetDatabase, previous: typeof transactions.$inferSelect | undefined, paymentId: string, useBackupAccount = false) {
  const { db } = database;
  const current = coverOf(database, paymentId);
  if (!current && !useBackupAccount) return;
  const payment = db.select().from(transactions).where(eq(transactions.id, paymentId)).get()!;
  const moneyChanged = previous?.accountId !== payment.accountId || previous.date !== payment.date || previous.amount !== payment.amount || previous.kind !== payment.kind;
  if (!moneyChanged) return;
  const planned = plannedCover(database, payment);
  if (!planned) {
    if (current) removeLedgerRows(database, [current.cover, current.other]);
    return;
  }
  const { cover, other } = planned;
  assertLedgerChangeAllowed(database, current?.cover, cover);
  assertLedgerChangeAllowed(database, current?.other, other);
  db.insert(transactions).values(cover).onConflictDoUpdate({ target: transactions.id, set: cover }).run();
  db.insert(transactions).values(other).onConflictDoUpdate({ target: transactions.id, set: other }).run();
  db.update(transactions).set({ transferTransactionId: other.id }).where(eq(transactions.id, cover.id)).run();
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
    assertAccountNameFree(database, account.name);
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
  if (!transactionStatuses.includes(input.status)) throw userError("errors.ledger.chooseStatus");
  return sqlite.transaction(() => {
    const previous = input.id ? db.select().from(transactions).where(eq(transactions.id, input.id)).get() : undefined;
    if (input.id && !previous) throw userError("errors.ledger.notFound");
    if (previous?.kind === "utang" || previous?.parentTransactionId) throw userError("errors.ledger.openParent");
    if (input.requireAmount && !input.amount && !input.splits?.length && !input.transferAccountId && previous?.amount !== 0) {
      throw userError("errors.ledger.amountNonzero");
    }
    const accountList = db.select().from(accounts).all();
    const account = accountList.find(({ id }) => id === input.accountId);
    const counterpart = previous?.transferTransactionId ? db.select().from(transactions).where(eq(transactions.id, previous.transferTransactionId)).get() : undefined;
    const target = accountList.find(({ id }) => id === input.transferAccountId);
    const children = previous?.isSplitParent ? db.select().from(transactions).where(eq(transactions.parentTransactionId, previous.id)).all() : [];
    if (!account || (account.closed && account.id !== previous?.accountId)) throw userError("errors.account.chooseOpen");
    if (input.transferAccountId && (!target || target.id === account.id || (target.closed && target.id !== counterpart?.accountId))) {
      throw userError("errors.ledger.differentDestination");
    }
    if (input.transferAccountId && input.splits?.length) throw userError("errors.ledger.transferOrSplit");
    if (previous?.kind === "opening_balance" && (target || input.splits?.length)) {
      throw userError("errors.ledger.openingSingle");
    }
    assertLedgerChangeAllowed(database, previous, input);
    ensureCycleDates(database, input.date);
    const id = previous?.id ?? randomUUID();
    const patch = { date: input.date, notes: input.notes, status: input.status };
    // Unique, so it belongs to the main row only, never to split children or the other side of a transfer.
    const external = input.externalId === undefined ? {} : { externalId: input.externalId };

    // Imported splits that contain transfers retain the original link structure.
    if (children.some(({ kind }) => kind === "transfer") || counterpart?.parentTransactionId) {
      if (input.amount !== previous?.amount || input.accountId !== previous.accountId || input.date !== previous.date) {
        throw userError("errors.ledger.importedSplitEdit");
      }
      db.update(transactions).set({ notes: input.notes, status: input.status }).where(eq(transactions.id, id)).run();
      return id;
    }

    if (previous?.kind === "transfer" && !target) throw userError("errors.ledger.chooseDestination");
    if (target) {
      if (!input.amount) throw userError("errors.ledger.transferNonzero");
      const linkedId = counterpart?.id ?? randomUUID();
      const originalBudgetSide = accountList.find(({ id }) => id === previous?.accountId)?.onBudget ? previous : counterpart;
      const categoryId = input.categoryId === undefined ? originalBudgetSide?.categoryId ?? null : input.categoryId;
      const primary = { ...patch, ...external, id, accountId: account.id, amount: input.amount, kind: "transfer" as const,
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
      saveCover(database, previous, id);
      return id;
    }

    const splits = input.splits ?? [];
    if (splits.length === 1 || (splits.length > 0 && sumMoney(splits.map(({ amount }) => amount)) !== input.amount)) {
      throw userError("errors.ledger.splitsTotal");
    }
    const payeeId = regularPayee(database, input.payeeName);
    const rule = payeeId && db.select().from(payeeRules).where(eq(payeeRules.payeeId, payeeId)).get();
    const categoryId = splits.length ? null : input.categoryId === undefined ? (rule ? rule.categoryId : null) : input.categoryId;
    const values = { ...patch, ...external, id, accountId: account.id, amount: input.amount, categoryId, payeeId,
      kind: previous?.kind ?? "regular" as const, isSplitParent: splits.length > 0 };
    db.insert(transactions).values(values).onConflictDoUpdate({ target: transactions.id, set: values }).run();
    splits.forEach((split, index) => {
      const child = { ...patch, ...split, id: children[index]?.id ?? randomUUID(), payeeId,
        accountId: account.id, parentTransactionId: id };
      db.insert(transactions).values(child).onConflictDoUpdate({ target: transactions.id, set: child }).run();
    });
    for (const child of children.slice(splits.length)) db.delete(transactions).where(eq(transactions.id, child.id)).run();
    saveCover(database, previous, id, input.useBackupAccount);
    return id;
  }).immediate();
}

export function ledgerAccounts({ db }: BudgetDatabase) {
  const balances = new Map(db.select({ accountId: transactions.accountId, balance: sum(transactions.amount).mapWith(Number) }).from(transactions)
    .where(isNull(transactions.parentTransactionId)).groupBy(transactions.accountId).all().map(({ accountId, balance }) => [accountId, minorUnits(balance)]));
  return db.select().from(accounts).orderBy(accounts.sortOrder, accounts.name).all()
    .map((account) => ({ ...account, balance: balances.get(account.id) ?? 0 }));
}

export function toggleLedgerStatus(database: BudgetDatabase, id: string): "uncleared" | "cleared" {
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const row = db.select().from(transactions).where(eq(transactions.id, id)).get();
    if (!row) throw userError("errors.ledger.notFound");
    if (row.parentTransactionId) throw userError("errors.ledger.toggleParent");
    if (row.status === "reconciled") throw userError("errors.ledger.reconciledToggle");
    const nextStatus = row.status === "cleared" ? "uncleared" : "cleared";
    assertReconciliationsUnaffected(database, [row, { ...row, status: nextStatus }]);
    db.update(transactions).set({ status: nextStatus })
      .where(or(eq(transactions.id, row.id), eq(transactions.parentTransactionId, row.id))).run();
    return nextStatus;
  }).immediate();
}

/** Deletes ledger rows after checking that no statement depends on them. Planned entries they fulfilled become due again. */
export function removeLedgerRows(database: BudgetDatabase, rows: readonly (typeof transactions.$inferSelect)[], childIds: readonly string[] = []) {
  const { db } = database;
  if (rows.some(({ status }) => status === "reconciled")) throw userError("errors.ledger.reconciledDelete");
  const ids = [...rows.map(({ id }) => id), ...childIds];
  if (db.select({ id: statementMatches.transactionId }).from(statementMatches).where(inArray(statementMatches.transactionId, ids)).get()) {
    throw userError("errors.ledger.matchedDelete");
  }
  assertReconciliationsUnaffected(database, rows);
  db.update(plannedCashEntries).set({ transactionId: null }).where(inArray(plannedCashEntries.transactionId, ids)).run();
  db.delete(recurringCashResolutions).where(inArray(recurringCashResolutions.transactionId, ids)).run();
  const rootIds = rows.map(({ id }) => id);
  db.update(transactions).set({ transferTransactionId: null }).where(inArray(transactions.id, rootIds)).run();
  db.delete(transactions).where(inArray(transactions.id, rootIds)).run();
}

export function deleteLedgerEntry(database: BudgetDatabase, id: string) {
  const { db, sqlite } = database;
  sqlite.transaction(() => {
    const row = db.select().from(transactions).where(eq(transactions.id, id)).get();
    if (!row) throw userError("errors.ledger.notFound");
    if (row.parentTransactionId) throw userError("errors.ledger.deleteParent");
    if (row.kind === "utang") throw userError("errors.ledger.manageUtang");
    const utangLink = db.select({ id: utangRecords.id }).from(utangRecords).where(eq(utangRecords.transactionId, row.id)).get()
      ?? db.select({ id: utangPayments.id }).from(utangPayments).where(eq(utangPayments.transactionId, row.id)).get();
    if (utangLink) throw userError("errors.ledger.manageUtang");

    const children = row.isSplitParent ? db.select().from(transactions).where(eq(transactions.parentTransactionId, row.id)).all() : [];
    const counterpart = row.transferTransactionId
      ? db.select().from(transactions).where(eq(transactions.id, row.transferTransactionId)).get()
      : undefined;
    if (children.some(({ kind }) => kind === "transfer") || counterpart?.parentTransactionId) {
      throw userError("errors.ledger.importedSplitDelete");
    }
    const added = coverOf(database, row.id);
    removeLedgerRows(database, [row, ...(counterpart ? [counterpart] : []), ...(added ? [added.cover, added.other] : [])], children.map((child) => child.id));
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
