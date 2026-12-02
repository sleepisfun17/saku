import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { openBudgetDatabase } from ".";
import { accountPickerGroups, changeSidebarAccount, removeSidebarGroup, reorderSidebarGroup, saveSidebarGroup, sidebarAccountLayout } from "./accountSidebar";
import { accountForecast } from "./cashForecast";
import { ledgerWorkspace } from "./ledger";
import { accounts, contacts, transactions, utangAccountLinks } from "./schema";

describe("account sidebar organization", () => {
  it("uses saved group and account order in pickers and moves Utang to the end", () => {
    const database = openBudgetDatabase(":memory:");
    const { db } = database;
    try {
      const utang = saveSidebarGroup(database, "Utang");
      const wallets = saveSidebarGroup(database, "Wallets");
      const banks = saveSidebarGroup(database, "Banks");
      reorderSidebarGroup(database, banks, "up");
      db.insert(accounts).values([
        { id: "bank", name: "Bank", type: "checking", sidebarGroupId: banks },
        { id: "late", name: "Alpha", type: "cash", sidebarGroupId: wallets, sidebarOrder: 1 },
        { id: "early", name: "Zulu", type: "cash", sidebarGroupId: wallets, sidebarOrder: 0 },
        { id: "loan", name: "Linked loan", type: "other", sidebarGroupId: wallets, sidebarOrder: 2 },
        { id: "named", name: "Unlinked loan", type: "other", sidebarGroupId: utang },
        { id: "ungrouped", name: "Savings", type: "savings" },
        { id: "closed", name: "Old bank", type: "checking", closed: true },
      ]).run();
      db.insert(contacts).values({ id: "person", name: "Person" }).run();
      db.insert(utangAccountLinks).values({ accountId: "loan", contactId: "person", direction: "lent" }).run();
      const labels = (groups: ReturnType<typeof accountPickerGroups>) =>
        groups.map(({ label, accounts }) => [label, accounts.map(({ id }) => id)]);

      expect(labels(accountPickerGroups(database))).toEqual([
        ["Banks", ["bank"]], ["Wallets", ["early", "late"]], ["Ungrouped", ["ungrouped"]], ["Utang", ["named", "loan"]],
      ]);
      expect(labels(accountPickerGroups(database, { includeClosed: true })).slice(-2)).toEqual([
        ["Closed accounts", ["closed"]], ["Utang", ["named", "loan"]],
      ]);
      expect(accountForecast(database, undefined, "2026-11-28").forecast?.account.id).toBe("bank");
      expect(accountForecast(database, "loan", "2026-11-28").forecast?.account.id).toBe("loan");
      expect(sidebarAccountLayout(database, db.select().from(accounts).all()).groups[0].name).toBe("Utang");
    } finally { database.sqlite.close(); }
  });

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
