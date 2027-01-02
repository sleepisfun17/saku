import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getMessages } from "../i18n";
import { ledgerPageSize } from "../domain/ledgerQuery";
import { openBudgetDatabase, type BudgetDatabase } from ".";
import { deleteAccount, setAccountClosed, updateAccount } from "./accounts";
import { exportBudgetBackup, restoreBudgetBackup } from "./backup";
import { createBridgeReceipt } from "./bridge";
import { createLedgerAccount, deleteLedgerEntry, ledgerAccounts, saveLedgerEntry } from "./ledger";
import { ledgerPage } from "./ledgerPage";
import { accounts, transactions } from "./schema";
import { findShortfall } from "./shortfall";

let database: BudgetDatabase;
let app: string;
let bank: string;
const day = "2026-11-10";
const all = () => database.db.select().from(transactions).all();
const transfers = () => all().filter(({ kind }) => kind === "transfer").map(({ accountId, amount, date }) => ({ accountId, amount, date }));
const balance = (id: string) => ledgerAccounts(database).find((account) => account.id === id)!.balance;
const link = (backupAccountId: string | null) => updateAccount(database, { id: app, name: "PayPay", type: "e_wallet", backupAccountId });
const pay = (amount: number, more: Partial<Parameters<typeof saveLedgerEntry>[1]> = {}) =>
  saveLedgerEntry(database, { accountId: app, date: day, amount: -amount, payeeName: "Amazon", notes: "", status: "uncleared", useBackupAccount: true, ...more });

beforeEach(() => {
  database = openBudgetDatabase(":memory:");
  app = createLedgerAccount(database, { name: "PayPay", type: "e_wallet", onBudget: true }, { date: "2026-11-01", amount: 500 });
  bank = createLedgerAccount(database, { name: "PayPay Bank", type: "checking", onBudget: true }, { date: "2026-11-01", amount: 10000 });
  link(bank);
});
afterEach(() => database.sqlite.close());

describe("payments above the balance", () => {
  it("uses the account's own balance first and takes the rest from the backup account", () => {
    expect(findShortfall(database, { accountId: app, date: day, amount: -2000 }))
      .toEqual({ own: 500, rest: 1500, enough: true, backup: { id: bank, name: "PayPay Bank", balance: 10000 } });
    pay(2000);
    expect(transfers()).toEqual([{ accountId: app, amount: 1500, date: day }, { accountId: bank, amount: -1500, date: day }]);
    expect([balance(app), balance(bank)]).toEqual([0, 8500]);
    pay(300);
    expect([balance(app), balance(bank)]).toEqual([0, 8200]);
  });

  it("adds nothing when the balance is enough, the link is off, or the row comes from a statement", () => {
    pay(500);
    expect(transfers()).toEqual([]);
    pay(100, { useBackupAccount: undefined });
    link(null);
    pay(100);
    expect(transfers()).toEqual([]);
    expect(balance(app)).toBe(-200);
  });

  it("covers only the new payment when the balance was already below zero", () => {
    pay(4000, { useBackupAccount: undefined });
    pay(200);
    expect(transfers()[0]).toMatchObject({ amount: 200 });
  });

  it("adds no transfer when the backup account is short too", () => {
    expect(findShortfall(database, { accountId: app, date: day, amount: -20000 })).toMatchObject({ enough: false, backup: { balance: 10000 } });
    pay(20000);
    expect(transfers()).toEqual([]);
  });

  it("doesn't spend money twice when an older payment is added later", () => {
    pay(500, { date: "2026-11-12" });
    pay(300, { date: day });
    expect(transfers()[0]).toEqual({ accountId: app, amount: 300, date: day });
  });

  it("leaves an upcoming payment out of today's balance", () => {
    pay(500, { date: "2999-01-01" });
    pay(400);
    expect(transfers()).toEqual([]);
  });

  it("keeps the running balance at or above zero", () => {
    for (const amount of [900, 300, 250, 700]) pay(amount);
    const rows = all().filter(({ accountId }) => accountId === app).sort((a, b) => a.date.localeCompare(b.date) || (a.id < b.id ? -1 : 1));
    let running = 0;
    for (const { id, amount } of rows) {
      running += amount;
      // The ¥500 was there first, so only the payment that used it may come before or after the others.
      expect(running, id).toBeGreaterThanOrEqual(-500);
    }
    expect(running).toBe(0);
  });
});

describe("changing a payment", () => {
  it("corrects the transfer, removes it, and adds it back", () => {
    const id = pay(2000);
    pay(3000, { id, date: "2026-11-11" });
    expect(transfers()).toEqual([{ accountId: app, amount: 2500, date: "2026-11-11" }, { accountId: bank, amount: -2500, date: "2026-11-11" }]);
    pay(400, { id });
    expect(transfers()).toEqual([]);
    pay(700, { id });
    expect(transfers()[0]).toMatchObject({ amount: 200 });
  });

  it("leaves the transfer alone when the money stays the same", () => {
    const id = pay(2000);
    saveLedgerEntry(database, { accountId: app, date: "2026-11-05", amount: 1000, notes: "", status: "uncleared" });
    pay(2000, { id, notes: "Table mat" });
    expect(transfers()[0]).toMatchObject({ amount: 1500 });
  });

  it("doesn't add one to an older payment until its money changes", () => {
    const id = pay(2000, { useBackupAccount: undefined });
    pay(2000, { id, notes: "Table mat" });
    expect(transfers()).toEqual([]);
    pay(2100, { id });
    expect(transfers()[0]).toMatchObject({ amount: 1600 });
  });

  it("keeps an existing transfer right after the link is turned off", () => {
    const id = pay(2000);
    link(null);
    pay(1800, { id });
    expect(transfers()[0]).toMatchObject({ amount: 1300 });
  });

  it("removes the transfer with the payment, or when it becomes income or a transfer", () => {
    deleteLedgerEntry(database, pay(2000));
    expect(transfers()).toEqual([]);
    const income = pay(2000);
    pay(-2000, { id: income });
    expect(transfers()).toEqual([]);
    deleteLedgerEntry(database, income);
    const moved = pay(2000);
    pay(2000, { id: moved, transferAccountId: bank });
    expect(transfers()).toHaveLength(2);
    expect([balance(app), balance(bank)]).toEqual([-1500, 12000]);
  });

  it("keeps the payment when only its transfer is deleted", () => {
    const id = pay(2000);
    deleteLedgerEntry(database, all().find(({ accountId, kind }) => accountId === bank && kind === "transfer")!.id);
    expect(transfers()).toEqual([]);
    expect(all().some((row) => row.id === id)).toBe(true);
  });

  it("refuses to delete a payment whose transfer is reconciled", () => {
    const id = pay(2000);
    database.db.update(transactions).set({ status: "reconciled" }).where(eq(transactions.accountId, bank)).run();
    expect(() => deleteLedgerEntry(database, id)).toThrow();
    expect(transfers()).toHaveLength(2);
  });
});

describe("around the link", () => {
  it("covers receipts from another app, once", () => {
    const receipt = { externalId: "pantry:1", date: day, accountId: app, payeeName: "AEON", amount: -900, notes: "", status: "uncleared" as const, splits: [] };
    createBridgeReceipt(database, receipt);
    createBridgeReceipt(database, receipt);
    expect(transfers()).toEqual([{ accountId: app, amount: 400, date: day }, { accountId: bank, amount: -400, date: day }]);
  });

  it("says on both sides what the transfer was for", () => {
    pay(2000);
    pay(100, { payeeName: "", notes: "Bus" });
    const page = ledgerPage(database, { search: "", account: "", status: "", category: "", payee: "", sort: "date", descending: true, page: 1 }, { today: day, t: getMessages("en") });
    expect(page.rowIds.length).toBeLessThan(ledgerPageSize);
    expect(Object.values(page.coveredPayments).sort()).toEqual(["Amazon", "Amazon", "Bus", "Bus"]);
  });

  it("only accepts an open account with the same scope, and forgets one that closes", () => {
    const card = createLedgerAccount(database, { name: "Card", type: "credit_card", onBudget: true });
    const off = createLedgerAccount(database, { name: "Savings", type: "savings", onBudget: false });
    const spare = createLedgerAccount(database, { name: "Spare", type: "checking", onBudget: true });
    for (const id of [card, off, app, "missing"]) expect(() => link(id)).toThrow();
    const linked = () => database.db.select().from(accounts).where(eq(accounts.id, app)).get()!.backupAccountId;
    expect(linked()).toBe(bank);
    link(spare);
    setAccountClosed(database, spare, true);
    expect(linked()).toBeNull();
    setAccountClosed(database, spare, false);
    link(spare);
    deleteAccount(database, spare);
    expect(linked()).toBeNull();
  });

  it("survives a backup and restore", () => {
    const id = pay(2000);
    const copy = openBudgetDatabase(":memory:");
    restoreBudgetBackup(copy, JSON.parse(JSON.stringify(exportBudgetBackup(database))));
    expect(copy.db.select().from(transactions).where(eq(transactions.coversTransactionId, id)).all()).toHaveLength(1);
    expect(copy.db.select().from(accounts).where(eq(accounts.id, app)).get()!.backupAccountId).toBe(bank);
    copy.sqlite.close();
  });
});
