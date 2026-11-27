import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { openBudgetDatabase } from ".";
import { changeSidebarAccount, removeSidebarGroup, reorderSidebarGroup, saveSidebarGroup, sidebarAccountLayout } from "./accountSidebar";
import { ledgerWorkspace } from "./ledger";
import { accounts, transactions } from "./schema";

describe("account sidebar organization", () => {
  it("orders legacy accounts, moves accounts within and between groups, and persists group order", () => {
    const database = openBudgetDatabase(":memory:");
    const { db, sqlite } = database;
    try {
      db.insert(accounts).values([
        { id: "cash", name: "Cash", type: "cash", sortOrder: 0 },
        { id: "bank", name: "Bank", type: "checking", sortOrder: 1 },
        { id: "loan", name: "Loan", type: "other", sortOrder: 2, onBudget: false },
        { id: "closed", name: "Closed wallet", type: "cash", closed: true },
      ]).run();
      db.insert(transactions).values({ id: "opening", accountId: "bank", date: "2026-11-27", amount: 620 }).run();
      const layout = () => sidebarAccountLayout(database, ledgerWorkspace(database).accounts);
      expect(layout().ungrouped.map(({ id }) => id)).toEqual(["cash", "bank", "loan"]);

      const everyday = saveSidebarGroup(database, "Everyday");
      const debts = saveSidebarGroup(database, "Debts");
      changeSidebarAccount(database, "cash", { groupId: everyday });
      changeSidebarAccount(database, "bank", { groupId: everyday });
      changeSidebarAccount(database, "loan", { groupId: debts });
      changeSidebarAccount(database, "bank", { direction: "up" });
      reorderSidebarGroup(database, debts, "up");
      saveSidebarGroup(database, "Utang", debts);
      expect(layout().groups.map(({ name, accounts }) => [name, accounts.map(({ id }) => id)])).toEqual([
        ["Utang", ["loan"]], ["Everyday", ["bank", "cash"]],
      ]);
      expect(layout().ungrouped).toEqual([]);
      expect(layout().groups[1].accounts[0]).toMatchObject({ balance: 620, sortOrder: 1, onBudget: true });
      expect(ledgerWorkspace(database).entries[0]).toMatchObject({ accountId: "bank", amount: 620 });
      expect(() => saveSidebarGroup(database, "UTANG")).toThrow(/already uses/);
      expect(() => changeSidebarAccount(database, "bank", { groupId: "absent" })).toThrow(/existing account group/);
      expect(layout().groups[1].accounts.map(({ id }) => id)).toEqual(["bank", "cash"]);

      changeSidebarAccount(database, "cash", { groupId: null });
      removeSidebarGroup(database, everyday);
      changeSidebarAccount(database, "bank", { direction: "down" });
      expect(layout().ungrouped.map(({ id }) => id)).toEqual(["cash", "bank"]);
      expect(db.select().from(accounts).where(eq(accounts.id, "bank")).get()).toMatchObject({ sidebarGroupId: null, sortOrder: 1 });
      expect(layout().groups.map(({ name }) => name)).toEqual(["Utang"]);
    } finally {
      sqlite.close();
    }
  });

  it("places dropped accounts and groups relative to their targets without duplicating entries", () => {
    const database = openBudgetDatabase(":memory:");
    const { db, sqlite } = database;
    try {
      db.insert(accounts).values([
        { id: "cash", name: "Cash", type: "cash" }, { id: "bank", name: "Bank", type: "checking" },
        { id: "savings", name: "Savings", type: "savings" },
      ]).run();
      const layout = () => sidebarAccountLayout(database, ledgerWorkspace(database).accounts);
      const daily = saveSidebarGroup(database, "Daily");
      const future = saveSidebarGroup(database, "Future");
      changeSidebarAccount(database, "cash", { groupId: daily, placement: { targetId: null, after: false } });
      changeSidebarAccount(database, "bank", { groupId: daily, placement: { targetId: "cash", after: false } });
      changeSidebarAccount(database, "savings", { groupId: future, placement: { targetId: null, after: false } });
      changeSidebarAccount(database, "savings", { groupId: daily, placement: { targetId: "bank", after: true } });
      changeSidebarAccount(database, "bank", { groupId: daily, placement: { targetId: null, after: false } });
      reorderSidebarGroup(database, future, { targetId: daily, after: false });
      expect(layout().groups[0]).toMatchObject({ name: "Future", accounts: [] });
      expect(layout().groups[1].accounts.map(({ id }) => id)).toEqual(["savings", "cash", "bank"]);

      expect(() => changeSidebarAccount(database, "bank", { groupId: future, placement: { targetId: "cash", after: false } }))
        .toThrow(/drop target moved/);
      changeSidebarAccount(database, "savings", { groupId: null, placement: { targetId: null, after: false } });
      expect(layout().ungrouped.map(({ id }) => id)).toEqual(["savings"]);
      expect(layout().groups[1].accounts.map(({ id }) => id)).toEqual(["cash", "bank"]);
    } finally {
      sqlite.close();
    }
  });
});
