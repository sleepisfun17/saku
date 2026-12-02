import { describe, expect, it } from "vitest";
import { openBudgetDatabase } from ".";
import { budgetWorkspace } from "./budget";
import { createLedgerAccount, ledgerAccounts, ledgerWorkspace, saveLedgerEntry } from "./ledger";
import { categories, categoryGroups, transactions } from "./schema";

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
});
