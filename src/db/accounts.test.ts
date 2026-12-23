import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openBudgetDatabase, type BudgetDatabase } from ".";
import { accountsWithActivity, deleteAccount, setAccountClosed, updateAccount } from "./accounts";
import { createLedgerAccount, saveLedgerEntry } from "./ledger";
import { accounts, plannedCashEntries, transactions } from "./schema";

let database: BudgetDatabase;
let bank: string;
let cash: string;
const date = "2026-11-10";
const account = (id: string) => database.db.select().from(accounts).where(eq(accounts.id, id)).get();
const spend = (accountId: string, amount: number) => saveLedgerEntry(database, { accountId, date, amount, notes: "", status: "uncleared" });

beforeEach(() => {
  database = openBudgetDatabase(":memory:");
  createLedgerAccount(database, { name: "Bank", type: "checking", onBudget: true }, { date, amount: 5000 });
  createLedgerAccount(database, { name: "Cash", type: "cash", onBudget: true });
  [bank, cash] = ["Bank", "Cash"].map((name) => database.db.select().from(accounts).where(eq(accounts.name, name)).get()!.id);
});
afterEach(() => database.sqlite.close());

describe("account changes", () => {
  it("renames an account and fixes its budget scope once it has activity", () => {
    updateAccount(database, { id: bank, name: " Savings ", type: "savings", onBudget: false });
    expect(account(bank)).toMatchObject({ name: "Savings", type: "savings", onBudget: false });
    spend(bank, -100);
    expect([...accountsWithActivity(database)]).toEqual([bank]);
    expect(() => updateAccount(database, { id: bank, name: "X", type: "savings", onBudget: true })).toThrow(/budget scope/);
    expect(() => updateAccount(database, { id: bank, name: " ", type: "savings" })).toThrow(/name/);
    updateAccount(database, { id: bank, name: "Main", type: "checking" });
    expect(account(bank)).toMatchObject({ name: "Main", onBudget: false });
  });

  it("closes an account only at zero with nothing scheduled, and reopens it", () => {
    expect(() => setAccountClosed(database, bank, true)).toThrow(/zero/);
    spend(bank, -5000);
    database.db.insert(plannedCashEntries).values({ id: "plan", accountId: bank, dueDate: "2026-12-01", amount: -100, title: "Bill" }).run();
    expect(() => setAccountClosed(database, bank, true)).toThrow(/schedules/);
    database.db.delete(plannedCashEntries).run();
    setAccountClosed(database, bank, true);
    expect(account(bank)?.closed).toBe(true);
    setAccountClosed(database, bank, false);
    expect(account(bank)?.closed).toBe(false);
  });

  it("deletes only accounts that were never used", () => {
    spend(cash, -100);
    expect(() => deleteAccount(database, cash)).toThrow(/Close it instead/);
    deleteAccount(database, bank);
    expect(account(bank)).toBeUndefined();
    expect(database.db.select().from(transactions).all()).toMatchObject([{ accountId: cash }]);
    expect(() => deleteAccount(database, bank)).toThrow(/not found/);
  });
});
