import { and, eq, isNull } from "drizzle-orm";
import { assertDate } from "../domain/cycleEngine";
import { accountUtangBalance, repayUtang, utangDirections, type UtangDirection } from "../domain/utangEngine";
import type { BudgetDatabase } from ".";
import { saveLedgerEntry } from "./ledger";
import { accounts, contacts, transactions, utangAccountLinks } from "./schema";
import { userError } from "../i18n/errors";

export function saveUtangAccount({ db }: BudgetDatabase, input: { accountId: string; contactId: string; direction: UtangDirection; dueDate?: string }) {
  const account = db.select().from(accounts).where(eq(accounts.id, input.accountId)).get();
  if (!account) throw userError("errors.utang.chooseTrackAccount");
  if (!db.select().from(contacts).where(eq(contacts.id, input.contactId)).get()) throw userError("errors.utang.chooseContact");
  if (!utangDirections.includes(input.direction)) throw userError("errors.utang.chooseDirection");
  const values = { ...input, dueDate: input.dueDate ? assertDate(input.dueDate) : null };
  db.insert(utangAccountLinks).values(values).onConflictDoUpdate({ target: utangAccountLinks.accountId, set: values }).run();
}

export function unlinkUtangAccount({ db }: BudgetDatabase, accountId: string) {
  db.delete(utangAccountLinks).where(eq(utangAccountLinks.accountId, accountId)).run();
}

const ledgerFields = { id: transactions.id, date: transactions.date, amount: transactions.amount, notes: transactions.notes };

export function accountUtangLoans({ db }: BudgetDatabase) {
  const links = db.select({ link: utangAccountLinks, account: accounts }).from(utangAccountLinks)
    .innerJoin(accounts, eq(accounts.id, utangAccountLinks.accountId)).all();
  const movements = db.select({ ...ledgerFields, accountId: transactions.accountId }).from(transactions)
    .innerJoin(utangAccountLinks, eq(utangAccountLinks.accountId, transactions.accountId))
    .where(isNull(transactions.parentTransactionId)).all();
  const byAccount = new Map<string, typeof movements>();
  for (const movement of movements) {
    const group = byAccount.get(movement.accountId) ?? [];
    group.push(movement);
    byAccount.set(movement.accountId, group);
  }
  return links.map(({ account, link }) => ({ ...link, account,
    ...accountUtangBalance(link.direction, byAccount.get(account.id) ?? []) }));
}

export function repayAccountUtang(database: BudgetDatabase, input: { accountId: string; walletId: string; date: string; amount: number; notes: string }) {
  const { db, sqlite } = database;
  const date = assertDate(input.date);
  return sqlite.transaction(() => {
    const link = db.select().from(utangAccountLinks).where(eq(utangAccountLinks.accountId, input.accountId)).get();
    if (!link) throw userError("errors.utang.notTracked");
    if (db.select().from(utangAccountLinks).where(eq(utangAccountLinks.accountId, input.walletId)).get()) {
      throw userError("errors.utang.chooseWallet");
    }
    const movements = db.select(ledgerFields).from(transactions)
      .where(and(eq(transactions.accountId, link.accountId), isNull(transactions.parentTransactionId))).all();
    const balance = accountUtangBalance(link.direction, movements);
    const datedBalance = accountUtangBalance(link.direction, movements.filter((entry) => entry.date <= date));
    const { cashMovement } = repayUtang({ ...balance, remainingAmount: Math.min(balance.remainingAmount, datedBalance.remainingAmount) }, input.amount);
    return saveLedgerEntry(database, { accountId: input.walletId, transferAccountId: link.accountId, date,
      amount: cashMovement, notes: input.notes || "Loan repayment", status: "uncleared" });
  }).immediate();
}
