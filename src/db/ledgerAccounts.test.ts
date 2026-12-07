import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { openBudgetDatabase } from ".";
import { budgetWorkspace } from "./budget";
import { createLedgerAccount, deleteLedgerEntry, ledgerAccounts, ledgerWorkspace, saveLedgerEntry, toggleLedgerStatus } from "./ledger";
import { categories, categoryGroups, contacts, plannedCashEntries, statementMatches, transactions, utangRecords } from "./schema";

describe("ledger account setup and category accounting", () => {
  it("creates signed opening balances without reporting them as income or spending", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      const date = "2026-11-25";
      const bank = createLedgerAccount(database, { name: "Bank", type: "checking" }, { date, amount: 500 });
      createLedgerAccount(database, { name: "Debt", type: "other", onBudget: false }, { date, amount: -100 });
      createLedgerAccount(database, { name: "Empty", type: "cash" }, { date: "", amount: 0 });
      expect(() => createLedgerAccount(database, { name: "Invalid", type: "cash" }, { date: "bogus", amount: 5 })).toThrow();
      const rows = database.db.select().from(transactions).all();
      expect(rows).toHaveLength(2);
      expect(rows.every(({ kind }) => kind === "opening_balance")).toBe(true);
      expect(ledgerAccounts(database).map(({ name, balance }) => [name, balance])).toEqual([["Bank", 500], ["Debt", -100], ["Empty", 0]]);
      expect(budgetWorkspace(database, "2026-11", date)).toMatchObject({ onBudgetBalance: 500, income: 0, spent: 0 });
      const id = rows.find(({ accountId }) => accountId === bank)!.id;
      expect(() => saveLedgerEntry(database, { id, accountId: bank, date, amount: 500, notes: "", status: "uncleared",
        splits: [{ amount: 200, notes: "", categoryId: null }, { amount: 300, notes: "", categoryId: null }] })).toThrow(/opening balance/);
    } finally { database.sqlite.close(); }
  });

  it("edits the on-budget transfer category from either side and preserves ledger balance semantics", () => {
    const database = openBudgetDatabase(":memory:");
    const { db } = database;
    try {
      const date = "2026-11-26";
      const bank = createLedgerAccount(database, { name: "Bank", type: "checking" });
      const tracking = createLedgerAccount(database, { name: "Tracking", type: "other", onBudget: false });
      db.insert(categoryGroups).values({ id: "group", name: "Expenses" }).run();
      db.insert(categories).values([{ id: "one", name: "One", groupId: "group" }, { id: "two", name: "Two", groupId: "group" }]).run();
      const input = { accountId: tracking, transferAccountId: bank, amount: 40, date, status: "uncleared" as const, notes: "" };
      const id = saveLedgerEntry(database, { ...input, categoryId: "one" });
      const onBudget = () => db.select().from(transactions).all().find(({ accountId, kind }) => accountId === bank && kind === "transfer")!;
      expect(onBudget()).toMatchObject({ amount: -40, categoryId: "one" });
      saveLedgerEntry(database, { ...input, id });
      expect(onBudget().categoryId).toBe("one");
      saveLedgerEntry(database, { ...input, id: onBudget().id, accountId: bank, transferAccountId: tracking, amount: -40, categoryId: "two" });
      expect(budgetWorkspace(database, "2026-11", date).rows.find(({ categoryId }) => categoryId === "two")?.activity).toBe(-40);
      saveLedgerEntry(database, { ...input, id, categoryId: null });
      expect(onBudget().categoryId).toBeNull();
      saveLedgerEntry(database, { accountId: bank, date: "2026-12-26", amount: 50, notes: "", status: "uncleared",
        splits: [{ amount: 20, notes: "", categoryId: null }, { amount: 30, notes: "", categoryId: null }] });
      expect(ledgerAccounts(database)).toEqual(ledgerWorkspace(database).accounts);
      expect(ledgerAccounts(database).map(({ balance }) => balance)).toEqual([10, 40]);
    } finally { database.sqlite.close(); }
  });

  it("toggles uncleared/cleared status including split children while locking reconciled entries", () => {
    const database = openBudgetDatabase(":memory:");
    const { db } = database;
    try {
      const bank = createLedgerAccount(database, { name: "Bank", type: "checking" });
      const cash = createLedgerAccount(database, { name: "Cash", type: "cash" });
      const splitId = saveLedgerEntry(database, {
        accountId: bank, date: "2026-11-26", amount: -100, notes: "Split", status: "uncleared",
        splits: [{ amount: -60, categoryId: null, notes: "A" }, { amount: -40, categoryId: null, notes: "B" }],
      });
      expect(toggleLedgerStatus(database, splitId)).toBe("cleared");
      expect(db.select().from(transactions).all().every((row) => row.status === "cleared")).toBe(true);
      expect(toggleLedgerStatus(database, splitId)).toBe("uncleared");
      expect(db.select().from(transactions).all().every((row) => row.status === "uncleared")).toBe(true);

      const transferId = saveLedgerEntry(database, {
        accountId: bank, transferAccountId: cash, date: "2026-11-26", amount: -50, notes: "", status: "uncleared",
      });
      expect(toggleLedgerStatus(database, transferId)).toBe("cleared");
      const transferRows = db.select().from(transactions).all().filter((row) => row.kind === "transfer");
      expect(transferRows.find((row) => row.id === transferId)?.status).toBe("cleared");
      expect(transferRows.find((row) => row.id !== transferId)?.status).toBe("uncleared");

      db.insert(transactions).values({ id: "rec", accountId: bank, date: "2026-11-20", amount: 100, status: "reconciled" }).run();
      expect(() => toggleLedgerStatus(database, "rec")).toThrow(/reconciled/i);
    } finally { database.sqlite.close(); }
  });

  it("deletes regular, split, and transfer entries, unlinks planned cash, and guards protected entries", () => {
    const database = openBudgetDatabase(":memory:");
    const { db } = database;
    try {
      const bank = createLedgerAccount(database, { name: "Bank", type: "checking" });
      const cash = createLedgerAccount(database, { name: "Cash", type: "cash" });

      const regularId = saveLedgerEntry(database, {
        accountId: bank, date: "2026-11-26", amount: -250, payeeName: "Cafe", notes: "", status: "uncleared",
      });
      db.insert(plannedCashEntries).values({
        id: "plan-1", accountId: bank, title: "Cafe", dueDate: "2026-11-26", amount: -250, transactionId: regularId,
      }).run();
      deleteLedgerEntry(database, regularId);
      expect(db.select().from(transactions).all()).toHaveLength(0);
      expect(db.select().from(plannedCashEntries).get()?.transactionId).toBeNull();

      const splitId = saveLedgerEntry(database, {
        accountId: bank, date: "2026-11-26", amount: -100, notes: "", status: "cleared",
        splits: [{ amount: -60, categoryId: null, notes: "" }, { amount: -40, categoryId: null, notes: "" }],
      });
      const childId = db.select().from(transactions).all().find((row) => row.parentTransactionId === splitId)!.id;
      expect(() => deleteLedgerEntry(database, childId)).toThrow(/parent/i);
      deleteLedgerEntry(database, splitId);
      expect(db.select().from(transactions).all()).toHaveLength(0);

      const transferId = saveLedgerEntry(database, {
        accountId: bank, transferAccountId: cash, date: "2026-11-26", amount: -500, notes: "", status: "uncleared",
      });
      deleteLedgerEntry(database, transferId);
      expect(db.select().from(transactions).all()).toHaveLength(0);

      db.insert(transactions).values([
        { id: "rec", accountId: bank, date: "2026-11-20", amount: 100, status: "reconciled" },
        { id: "matched", accountId: bank, date: "2026-11-21", amount: -100, status: "cleared" },
        { id: "utang-tx", accountId: bank, date: "2026-11-22", amount: -100, status: "uncleared", kind: "utang" },
        { id: "utang-linked", accountId: bank, date: "2026-11-22", amount: -100, status: "uncleared" },
      ]).run();
      db.insert(statementMatches).values({ accountId: bank, sourceKey: "s1", transactionId: "matched" }).run();
      db.insert(contacts).values({ id: "c1", name: "Alex" }).run();
      db.insert(utangRecords).values({
        id: "u1", contactId: "c1", direction: "lent", title: "Lunch", principalAmount: 100, remainingAmount: 100,
        createdDate: "2026-11-22", status: "open", transactionId: "utang-linked",
      }).run();

      expect(() => deleteLedgerEntry(database, "rec")).toThrow(/reconciled/i);
      expect(() => deleteLedgerEntry(database, "matched")).toThrow(/bank statement/i);
      expect(() => deleteLedgerEntry(database, "utang-tx")).toThrow(/utang/i);
      expect(() => deleteLedgerEntry(database, "utang-linked")).toThrow(/utang/i);
      expect(db.select().from(transactions).where(eq(transactions.id, "rec")).get()).toBeDefined();
    } finally { database.sqlite.close(); }
  });
});
