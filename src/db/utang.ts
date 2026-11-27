import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { assertDate, cycleForDate } from "../domain/cycleEngine";
import { openUtang, repayUtang, type UtangDirection } from "../domain/utangEngine";
import { ensureCycleMonths, readSettings, type BudgetDatabase } from ".";
import { accounts, contacts, transactions, utangAccountLinks, utangPayments, utangRecords } from "./schema";

type CashEntry = { accountId?: string; date: string; notes?: string };

function createCashEntry(database: BudgetDatabase, entry: CashEntry, amount: number) {
  if (!entry.accountId) return null;
  const { db } = database;
  const account = db.select().from(accounts).where(eq(accounts.id, entry.accountId)).get();
  if (!account || account.closed) throw new RangeError("Choose an open account.");
  if (db.select().from(utangAccountLinks).where(eq(utangAccountLinks.accountId, account.id)).get()) {
    throw new RangeError("Choose a wallet or bank account that tracks cash.");
  }
  const month = cycleForDate(entry.date, readSettings(database)).nominalMonth;
  ensureCycleMonths(database, month, month);
  const id = randomUUID();
  db.insert(transactions).values({
    id, accountId: account.id, date: entry.date, amount, kind: "utang", notes: entry.notes,
  }).run();
  return id;
}

export function createUtang(database: BudgetDatabase, input: CashEntry & {
  contactId: string; direction: UtangDirection; title: string; principal: number; dueDate?: string;
}) {
  const { db, sqlite } = database;
  const title = input.title.trim();
  const createdDate = assertDate(input.date);
  const dueDate = input.dueDate ? assertDate(input.dueDate) : null;
  if (!title) throw new RangeError("Enter a title for the loan.");
  if (dueDate && dueDate < createdDate) throw new RangeError("The due date must be on or after the loan date.");
  const { record, cashMovement } = openUtang(input.direction, input.principal);
  return sqlite.transaction(() => {
    if (!db.select().from(contacts).where(eq(contacts.id, input.contactId)).get()) {
      throw new RangeError("Choose a contact.");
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
    if (!record) throw new RangeError("The loan was not found.");
    if (input.date < record.createdDate) throw new RangeError("The payment cannot predate the loan.");
    const { remainingAmount, status, cashMovement } = repayUtang(record, input.amount);
    const transactionId = createCashEntry(database, {
      ...input, notes: input.notes?.trim() || `Repayment · ${record.title}`,
    }, cashMovement);
    const payment = db.insert(utangPayments).values({
      id: randomUUID(), recordId: record.id, date: input.date, amount: input.amount, notes: input.notes, transactionId,
    }).returning().get();
    db.update(utangRecords).set({ remainingAmount, status }).where(eq(utangRecords.id, record.id)).run();
    return payment;
  }).immediate();
}
