import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { assertDate } from "../domain/cycleEngine";
import { sumMoney } from "../domain/money";
import { openUtang, repayUtang, type UtangDirection } from "../domain/utangEngine";
import { ensureCycleDates, type BudgetDatabase } from ".";
import { assertLedgerChangeAllowed, removeLedgerRows } from "./ledger";
import { accounts, contacts, transactions, utangAccountLinks, utangPayments, utangRecords } from "./schema";
import { userError } from "../i18n/errors";

type CashEntry = { accountId?: string; date: string; notes?: string };

function assertCashAccount({ db }: BudgetDatabase, id: string) {
  const account = db.select().from(accounts).where(eq(accounts.id, id)).get();
  if (!account || account.closed) throw userError("errors.account.chooseOpen");
  if (db.select().from(utangAccountLinks).where(eq(utangAccountLinks.accountId, id)).get()) {
    throw userError("errors.utang.chooseCashAccount");
  }
}

function createCashEntry(database: BudgetDatabase, entry: CashEntry, amount: number) {
  if (!entry.accountId) return null;
  const { db } = database;
  assertCashAccount(database, entry.accountId);
  ensureCycleDates(database, entry.date);
  const id = randomUUID();
  db.insert(transactions).values({
    id, accountId: entry.accountId, date: entry.date, amount, kind: "utang", notes: entry.notes,
  }).run();
  return id;
}

const paymentNotes = (notes: string | undefined, title: string) => notes?.trim() || `Repayment · ${title}`;

function cashEntry({ db }: BudgetDatabase, id: string | null) {
  return id ? db.select().from(transactions).where(eq(transactions.id, id)).get() : undefined;
}

/** Brings a loan's ledger entry in line with an edit. Returns null when the loan no longer has one; the caller then deletes it. */
function updateCashEntry(database: BudgetDatabase, previousId: string | null, entry: CashEntry, amount: number) {
  const previous = cashEntry(database, previousId);
  if (!previous || !entry.accountId) return createCashEntry(database, entry, amount);
  const { db } = database;
  const moved = previous.accountId !== entry.accountId;
  if (moved) assertCashAccount(database, entry.accountId);
  const next = { accountId: entry.accountId, date: entry.date, amount, status: moved ? "uncleared" as const : previous.status };
  assertLedgerChangeAllowed(database, previous, next);
  ensureCycleDates(database, entry.date);
  db.update(transactions).set({ ...next, notes: entry.notes }).where(eq(transactions.id, previous.id)).run();
  return previous.id;
}

function removeCashEntries(database: BudgetDatabase, ids: readonly (string | null)[]) {
  const rows = ids.map((id) => cashEntry(database, id)).filter((row) => row !== undefined);
  if (rows.length) removeLedgerRows(database, rows);
}

function findLoan({ db }: BudgetDatabase, id: string) {
  const record = db.select().from(utangRecords).where(eq(utangRecords.id, id)).get();
  if (!record) throw userError("errors.utang.loanNotFound");
  return { record, payments: db.select().from(utangPayments).where(eq(utangPayments.recordId, id)).all() };
}

function findPayment(database: BudgetDatabase, id: string) {
  const payment = database.db.select().from(utangPayments).where(eq(utangPayments.id, id)).get();
  if (!payment) throw userError("errors.utang.paymentNotFound");
  const { record, payments } = findLoan(database, payment.recordId);
  return { payment, record, others: payments.filter((other) => other.id !== id) };
}

/** The balance left after a set of repayments. */
function loanBalance(direction: UtangDirection, principal: number, payments: readonly { amount: number }[]) {
  const { record } = openUtang(direction, principal);
  const paid = sumMoney(payments.map(({ amount }) => amount));
  return paid ? repayUtang(record, paid) : record;
}

export function updateUtang(database: BudgetDatabase, input: CashEntry & {
  id: string; contactId: string; direction?: UtangDirection; title: string; principal: number; dueDate?: string;
}) {
  const { db, sqlite } = database;
  const title = input.title.trim();
  const createdDate = assertDate(input.date);
  const dueDate = input.dueDate ? assertDate(input.dueDate) : null;
  if (!title) throw userError("errors.utang.loanTitle");
  if (dueDate && dueDate < createdDate) throw userError("errors.utang.dueAfterLoan");
  sqlite.transaction(() => {
    const { record, payments } = findLoan(database, input.id);
    const direction = input.direction ?? record.direction;
    if (direction !== record.direction && payments.length) throw userError("errors.utang.directionLocked");
    if (!db.select().from(contacts).where(eq(contacts.id, input.contactId)).get()) throw userError("errors.utang.chooseContact");
    if (payments.some(({ date }) => date < createdDate)) throw userError("errors.utang.loanAfterPayment");
    const { cashMovement } = openUtang(direction, input.principal);
    if (sumMoney(payments.map(({ amount }) => amount)) > input.principal) throw userError("errors.utang.principalBelowPaid");
    const { remainingAmount, status } = loanBalance(direction, input.principal, payments);
    const transactionId = updateCashEntry(database, record.transactionId, { ...input, notes: title }, cashMovement);
    db.update(utangRecords).set({ contactId: input.contactId, direction, title, principalAmount: input.principal, remainingAmount, status,
      createdDate, dueDate, notes: input.notes ?? "", transactionId }).where(eq(utangRecords.id, record.id)).run();
    if (!transactionId) removeCashEntries(database, [record.transactionId]);
  }).immediate();
}

export function deleteUtang(database: BudgetDatabase, id: string) {
  const { db, sqlite } = database;
  sqlite.transaction(() => {
    const { record, payments } = findLoan(database, id);
    db.delete(utangPayments).where(eq(utangPayments.recordId, id)).run();
    db.delete(utangRecords).where(eq(utangRecords.id, id)).run();
    removeCashEntries(database, [record.transactionId, ...payments.map(({ transactionId }) => transactionId)]);
  }).immediate();
}

export function updateUtangPayment(database: BudgetDatabase, input: CashEntry & { id: string; amount: number }) {
  const { db, sqlite } = database;
  assertDate(input.date);
  sqlite.transaction(() => {
    const { payment, record, others } = findPayment(database, input.id);
    if (input.date < record.createdDate) throw userError("errors.utang.paymentPredates");
    const before = loanBalance(record.direction, record.principalAmount, others);
    const { remainingAmount, status, cashMovement } = repayUtang({ ...before, direction: record.direction, principalAmount: record.principalAmount }, input.amount);
    const transactionId = updateCashEntry(database, payment.transactionId, { ...input, notes: paymentNotes(input.notes, record.title) }, cashMovement);
    db.update(utangPayments).set({ date: input.date, amount: input.amount, notes: input.notes ?? "", transactionId })
      .where(eq(utangPayments.id, payment.id)).run();
    db.update(utangRecords).set({ remainingAmount, status }).where(eq(utangRecords.id, record.id)).run();
    if (!transactionId) removeCashEntries(database, [payment.transactionId]);
  }).immediate();
}

export function deleteUtangPayment(database: BudgetDatabase, id: string) {
  const { db, sqlite } = database;
  sqlite.transaction(() => {
    const { payment, record, others } = findPayment(database, id);
    const { remainingAmount, status } = loanBalance(record.direction, record.principalAmount, others);
    db.delete(utangPayments).where(eq(utangPayments.id, id)).run();
    db.update(utangRecords).set({ remainingAmount, status }).where(eq(utangRecords.id, record.id)).run();
    removeCashEntries(database, [payment.transactionId]);
  }).immediate();
}

export function createUtang(database: BudgetDatabase, input: CashEntry & {
  contactId: string; direction: UtangDirection; title: string; principal: number; dueDate?: string;
}) {
  const { db, sqlite } = database;
  const title = input.title.trim();
  const createdDate = assertDate(input.date);
  const dueDate = input.dueDate ? assertDate(input.dueDate) : null;
  if (!title) throw userError("errors.utang.loanTitle");
  if (dueDate && dueDate < createdDate) throw userError("errors.utang.dueAfterLoan");
  const { record, cashMovement } = openUtang(input.direction, input.principal);
  return sqlite.transaction(() => {
    if (!db.select().from(contacts).where(eq(contacts.id, input.contactId)).get()) {
      throw userError("errors.utang.chooseContact");
    }
    const transactionId = createCashEntry(database, { ...input, notes: title }, cashMovement);
    return db.insert(utangRecords).values({
      ...record, id: randomUUID(), contactId: input.contactId, title, createdDate, dueDate, notes: input.notes, transactionId,
    }).returning().get();
  }).immediate();
}

export function logUtangPayment(database: BudgetDatabase, input: CashEntry & { recordId: string; amount: number }) {
  const { db, sqlite } = database;
  assertDate(input.date);
  return sqlite.transaction(() => {
    const record = db.select().from(utangRecords).where(eq(utangRecords.id, input.recordId)).get();
    if (!record) throw userError("errors.utang.loanNotFound");
    if (input.date < record.createdDate) throw userError("errors.utang.paymentPredates");
    const { remainingAmount, status, cashMovement } = repayUtang(record, input.amount);
    const transactionId = createCashEntry(database, {
      ...input, notes: paymentNotes(input.notes, record.title),
    }, cashMovement);
    const payment = db.insert(utangPayments).values({
      id: randomUUID(), recordId: record.id, date: input.date, amount: input.amount, notes: input.notes, transactionId,
    }).returning().get();
    db.update(utangRecords).set({ remainingAmount, status }).where(eq(utangRecords.id, record.id)).run();
    return payment;
  }).immediate();
}
