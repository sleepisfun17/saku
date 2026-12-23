import { randomUUID } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import type { BudgetDatabase } from ".";
import {
  actualAllocationReferences,
  actualAllocations,
  budgetAllocations,
  categories,
  categoryGroups,
  categoryRuleHistory,
  categoryRules,
  payeeRules,
  payees,
  plannedCashEntries,
  recurringCashEntries,
  transactions,
} from "./schema";
import { userError } from "../i18n/errors";

export function createCategoryGroup(database: BudgetDatabase, input: { name: string; isIncome: boolean }) {
  const name = input.name.trim();
  if (!name) throw userError("errors.category.groupName");
  database.db.insert(categoryGroups).values({ id: randomUUID(), name, isIncome: input.isIncome }).run();
}

export function updateCategoryGroup(database: BudgetDatabase, input: { id: string; name: string; hidden?: boolean }) {
  const { db } = database;
  const group = db.select().from(categoryGroups).where(eq(categoryGroups.id, input.id)).get();
  if (!group) throw userError("errors.category.chooseGroup");
  const name = input.name.trim();
  if (!name) throw userError("errors.category.groupName");
  const hidden = input.hidden ?? group.hidden;
  db.update(categoryGroups).set({ name, hidden }).where(eq(categoryGroups.id, group.id)).run();
}

export function deleteCategoryGroup(database: BudgetDatabase, id: string) {
  const { db } = database;
  const group = db.select().from(categoryGroups).where(eq(categoryGroups.id, id)).get();
  if (!group) throw userError("errors.category.chooseGroup");
  if (db.select({ id: categories.id }).from(categories).where(eq(categories.groupId, id)).get()) {
    throw userError("errors.category.groupInUse");
  }
  db.delete(categoryGroups).where(eq(categoryGroups.id, id)).run();
}

export function createCategory(database: BudgetDatabase, input: { name: string; groupId: string }) {
  const { db } = database;
  const group = db.select().from(categoryGroups).where(eq(categoryGroups.id, input.groupId)).get();
  if (!group) throw userError("errors.category.chooseGroup");
  const name = input.name.trim();
  if (!name) throw userError("errors.category.categoryName");
  db.insert(categories).values({ id: randomUUID(), name, groupId: group.id, isIncome: group.isIncome }).run();
}

export function updateCategory(database: BudgetDatabase, input: { id: string; name: string; groupId: string; hidden?: boolean }) {
  const { db } = database;
  const category = db.select().from(categories).where(eq(categories.id, input.id)).get();
  if (!category) throw userError("errors.category.notFound");
  const group = db.select().from(categoryGroups).where(eq(categoryGroups.id, input.groupId)).get();
  if (!group) throw userError("errors.category.chooseGroup");
  if (group.isIncome !== category.isIncome) throw userError("errors.category.sameTypeGroup");
  const name = input.name.trim();
  if (!name) throw userError("errors.category.categoryName");
  const hidden = input.hidden ?? category.hidden;
  db.update(categories).set({ name, groupId: group.id, hidden }).where(eq(categories.id, category.id)).run();
}

export function deleteCategory(database: BudgetDatabase, id: string) {
  const { db, sqlite } = database;
  const category = db.select().from(categories).where(eq(categories.id, id)).get();
  if (!category) throw userError("errors.category.notFound");
  const inUse = Boolean(
    db.select({ id: transactions.id }).from(transactions).where(eq(transactions.categoryId, id)).get() ||
    db.select({ categoryId: budgetAllocations.categoryId }).from(budgetAllocations).where(and(eq(budgetAllocations.categoryId, id), ne(budgetAllocations.amount, 0))).get() ||
    db.select({ categoryId: actualAllocations.categoryId }).from(actualAllocations).where(eq(actualAllocations.categoryId, id)).get() ||
    db.select({ categoryId: actualAllocationReferences.categoryId }).from(actualAllocationReferences).where(eq(actualAllocationReferences.categoryId, id)).get() ||
    db.select({ categoryId: categoryRules.categoryId }).from(categoryRules).where(and(eq(categoryRules.sweepTargetId, id), ne(categoryRules.categoryId, id))).get() ||
    db.select({ categoryId: categoryRuleHistory.categoryId }).from(categoryRuleHistory).where(eq(categoryRuleHistory.categoryId, id)).get() ||
    db.select({ categoryId: categoryRuleHistory.categoryId }).from(categoryRuleHistory).where(eq(categoryRuleHistory.sweepTargetId, id)).get() ||
    db.select({ payeeId: payeeRules.payeeId }).from(payeeRules).where(eq(payeeRules.categoryId, id)).get() ||
    db.select({ id: plannedCashEntries.id }).from(plannedCashEntries).where(eq(plannedCashEntries.categoryId, id)).get() ||
    db.select({ id: recurringCashEntries.id }).from(recurringCashEntries).where(eq(recurringCashEntries.categoryId, id)).get()
  );
  if (inUse) throw userError("errors.category.inUse");
  sqlite.transaction(() => {
    // Only zero assignments can remain here.
    db.delete(budgetAllocations).where(eq(budgetAllocations.categoryId, id)).run();
    db.delete(categoryRules).where(eq(categoryRules.categoryId, id)).run();
    db.delete(categories).where(eq(categories.id, id)).run();
  })();
}

export function savePayeeRule(database: BudgetDatabase, payeeId: string, categoryId: string | null) {
  const { db } = database;
  if (!db.select().from(payees).where(eq(payees.id, payeeId)).get()) throw userError("errors.category.choosePayee");
  if (categoryId) db.insert(payeeRules).values({ payeeId, categoryId }).onConflictDoUpdate({ target: payeeRules.payeeId, set: { categoryId } }).run();
  else if (!db.delete(payeeRules).where(eq(payeeRules.payeeId, payeeId)).run().changes) throw userError("errors.category.chooseCategory");
}
