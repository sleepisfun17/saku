import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { ensureCycleMonths, openBudgetDatabase } from ".";
import { setAllocation } from "./budget";
import { createCategory, createCategoryGroup, deleteCategory, deleteCategoryGroup, savePayeeRule, updateCategory, updateCategoryGroup } from "./categories";
import { budgetAllocations, categories, categoryGroups, payeeRules, payees } from "./schema";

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
      expect(() => savePayeeRule(database, "market", null)).toThrow(/Choose a category/);
      expect(() => savePayeeRule(database, "ghost", "food")).toThrow(/Choose a payee/);
    } finally { database.sqlite.close(); }
  });

  it("updates and deletes categories with validation and reference checks", () => {
    const database = fixture();
    try {
      createCategoryGroup(database, { name: "Bills", isIncome: false });
      const bills = database.db.select().from(categoryGroups).all().find((row) => row.name === "Bills")!;

      updateCategory(database, { id: "food", name: " Groceries ", groupId: bills.id, hidden: true });
      const updated = database.db.select().from(categories).where(eq(categories.id, "food")).get();
      expect(updated?.name).toBe("Groceries");
      expect(updated?.groupId).toBe(bills.id);
      expect(updated?.hidden).toBe(true);

      expect(() => updateCategory(database, { id: "food", name: "Food", groupId: "pay" })).toThrow(/same type/);
      expect(() => updateCategory(database, { id: "missing", name: "Food", groupId: bills.id })).toThrow(/not found/);
      expect(() => updateCategory(database, { id: "food", name: " ", groupId: bills.id })).toThrow(/Enter a category name/);

      savePayeeRule(database, "market", "food");
      expect(() => deleteCategory(database, "food")).toThrow(/in use/);

      savePayeeRule(database, "market", null);
      deleteCategory(database, "food");
      expect(database.db.select().from(categories).where(eq(categories.id, "food")).get()).toBeUndefined();
    } finally { database.sqlite.close(); }
  });

  it("deletes a category whose assignments are all back to zero", () => {
    const database = fixture();
    try {
      const cycle = ensureCycleMonths(database, "2026-12", "2026-12").get("2026-12")!;
      setAllocation(database, cycle.id, "food", 500);
      expect(() => deleteCategory(database, "food")).toThrow(/in use/);
      setAllocation(database, cycle.id, "food", 0);
      deleteCategory(database, "food");
      expect(database.db.select().from(categories).all()).toEqual([]);
      expect(database.db.select().from(budgetAllocations).all()).toEqual([]);
    } finally { database.sqlite.close(); }
  });

  it("updates and deletes category groups only when empty", () => {
    const database = fixture();
    try {
      updateCategoryGroup(database, { id: "living", name: " Daily ", hidden: true });
      const updated = database.db.select().from(categoryGroups).where(eq(categoryGroups.id, "living")).get();
      expect(updated?.name).toBe("Daily");
      expect(updated?.hidden).toBe(true);

      expect(() => updateCategoryGroup(database, { id: "living", name: " " })).toThrow(/Enter a group name/);
      expect(() => deleteCategoryGroup(database, "living")).toThrow(/Move or delete the categories/);

      deleteCategoryGroup(database, "pay");
      expect(database.db.select().from(categoryGroups).where(eq(categoryGroups.id, "pay")).get()).toBeUndefined();
    } finally { database.sqlite.close(); }
  });
});
