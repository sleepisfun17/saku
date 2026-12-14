import { describe, expect, it } from "vitest";
import { openBudgetDatabase, readSettings } from ".";
import { setAllocation } from "./budget";
import { saveLedgerEntry } from "./ledger";
import { resetBudget } from "./resetBudget";
import { accounts, categories, categoryGroups, payCycles, transactions } from "./schema";
import { saveSettings } from "./settings";

function seedBudget() {
  const database = openBudgetDatabase(":memory:");
  saveSettings(database, { ...readSettings(database), paydayDay: 10 }, "2026-12-01", "all");
  database.db.insert(accounts).values({ id: "acc-1", name: "Cash", type: "checking" }).run();
  database.db.insert(categoryGroups).values({ id: "grp-1", name: "Living" }).run();
  database.db.insert(categories).values({ id: "cat-1", groupId: "grp-1", name: "Food" }).run();
  saveLedgerEntry(database, {
    accountId: "acc-1",
    date: "2026-12-05",
    amount: -1500,
    categoryId: "cat-1",
    notes: "Lunch",
    status: "cleared",
  });
  const cycle = database.db.select().from(payCycles).all()[0];
  setAllocation(database, cycle.id, "cat-1", 10000);
  return database;
}

describe("resetBudget", () => {
  it("keep_setup removes transactions and allocations but keeps accounts, categories, and settings", () => {
    const database = seedBudget();
    try {
      resetBudget(database, "keep_setup");
      expect(database.db.select().from(transactions).all()).toHaveLength(0);
      expect(database.db.select().from(accounts).all()).toHaveLength(1);
      expect(database.db.select().from(categories).all()).toHaveLength(1);
      expect(readSettings(database).paydayDay).toBe(10);
    } finally {
      database.sqlite.close();
    }
  });

  it("empty removes everything and resets settings to defaults", () => {
    const database = seedBudget();
    try {
      resetBudget(database, "empty");
      expect(database.db.select().from(transactions).all()).toHaveLength(0);
      expect(database.db.select().from(accounts).all()).toHaveLength(0);
      expect(database.db.select().from(categories).all()).toHaveLength(0);
      expect(readSettings(database).paydayDay).toBe(25);
    } finally {
      database.sqlite.close();
    }
  });
});
