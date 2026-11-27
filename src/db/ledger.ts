import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { assertDate, cycleForDate } from "../domain/cycleEngine";
import { minorUnits, sumMoney } from "../domain/money";
import { ensureCycleMonths, readSettings, type BudgetDatabase } from ".";
import { accounts, categories, payeeRules, payees, transactionStatuses, transactions } from "./schema";

type Status = (typeof transactionStatuses)[number];
type Split = { amount: number; categoryId: string | null; notes: string };
type EntryInput = {
  id?: string; accountId: string; date: string; amount: number; payeeName?: string; categoryId?: string | null;
  notes: string; status: Status; transferAccountId?: string; splits?: Split[];
};

function regularPayee({ db }: BudgetDatabase, name?: string) {
  const label = name?.trim();
  if (!label) return null;
  const existing = db.select().from(payees).all().find((row) => !row.transferAccountId && row.name.toLowerCase() === label.toLowerCase());
  if (existing) return existing.id;
  const id = randomUUID();
  db.insert(payees).values({ id, name: label }).run();
  return id;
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
    const settings = readSettings(database);
    const cycle = cycleForDate(input.date, settings);
    ensureCycleMonths(database, cycle.nominalMonth, cycle.nominalMonth);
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
      for (const child of children) db.delete(transactions).where(eq(transactions.id, child.id)).run();
      const primary = { ...patch, id, accountId: account.id, amount: input.amount, kind: "transfer" as const,
        categoryId: account.onBudget && !target.onBudget ? input.categoryId ?? null : null, payeeId: null, isSplitParent: false };
      const linked = { ...patch, id: linkedId, accountId: target.id, amount: -input.amount, kind: "transfer" as const,
        categoryId: target.onBudget && !account.onBudget ? counterpart?.categoryId ?? null : null, payeeId: null, transferTransactionId: id,
        status: counterpart?.status ?? input.status };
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

export function ledgerWorkspace({ db }: BudgetDatabase) {
  const accountList = db.select().from(accounts).orderBy(accounts.sortOrder, accounts.name).all();
  const entries = db.select().from(transactions).orderBy(transactions.date, transactions.id).all();
  const balances = new Map<string, number>();
  for (const row of entries) if (!row.parentTransactionId) balances.set(row.accountId, sumMoney([balances.get(row.accountId) ?? 0, row.amount]));
  return { accounts: accountList.map((account) => ({ ...account, balance: balances.get(account.id) ?? 0 })),
    entries, payees: db.select().from(payees).orderBy(payees.name).all(), categories: db.select().from(categories).orderBy(categories.name).all() };
}
