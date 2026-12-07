import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { openBudgetDatabase } from ".";
import { createCategory, createCategoryGroup, savePayeeRule } from "./categories";
import { categories, categoryGroups, payeeRules, payees } from "./schema";

function fixture() {
  const database = openBudgetDatabase(":memory:");
  database.db.insert(categoryGroups).values([{ id: "living", name: "Living" }, { id: "pay", name: "Pay", isIncome: true }]).run();
  database.db.insert(categories).values({ id: "food", name: "Food", groupId: "living" }).run();
  database.db.insert(payees).values({ id: "market", name: "Market" }).run();
  return database;
}

describe("category workflows", () => {
  it("creates groups and rejects blank names", () => {
    const database = fixture();
    try {
      createCategoryGroup(database, { name: " Savings ", isIncome: true });
      const created = database.db.select().from(categoryGroups).all().find((row) => row.name === "Savings");
      expect(created?.isIncome).toBe(true);
      expect(() => createCategoryGroup(database, { name: " ", isIncome: false })).toThrow(/Enter a group name/);
    } finally { database.sqlite.close(); }
  });

  it("rejects an unknown group and inherits isIncome from the group", () => {
    const database = fixture();
    try {
      expect(() => createCategory(database, { name: "Misc", groupId: "missing" })).toThrow(/Choose a category group/);
      createCategory(database, { name: "Salary", groupId: "pay" });
      createCategory(database, { name: "Rent", groupId: "living" });
      const rows = database.db.select().from(categories).all();
      expect(rows.find((row) => row.name === "Salary")?.isIncome).toBe(true);
      expect(rows.find((row) => row.name === "Rent")?.isIncome).toBe(false);
      expect(() => createCategory(database, { name: "", groupId: "living" })).toThrow(/Enter a category name/);
    } finally { database.sqlite.close(); }
  });

  it("upserts and deletes payee rules and rejects unknown payees", () => {
    const database = fixture();
    const rule = () => database.db.select().from(payeeRules).where(eq(payeeRules.payeeId, "market")).get();
    try {
      createCategory(database, { name: "Rent", groupId: "living" });
      const rent = database.db.select().from(categories).all().find((row) => row.name === "Rent")!;
      savePayeeRule(database, "market", "food");
      expect(rule()?.categoryId).toBe("food");
      savePayeeRule(database, "market", rent.id);
      expect(rule()?.categoryId).toBe(rent.id);
      expect(database.db.select().from(payeeRules).all()).toHaveLength(1);
      savePayeeRule(database, "market", null);
      expect(rule()).toBeUndefined();
      expect(() => savePayeeRule(database, "ghost", "food")).toThrow(/Choose a payee/);
    } finally { database.sqlite.close(); }
  });
});
