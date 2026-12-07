import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { BudgetDatabase } from ".";
import { categories, categoryGroups, payeeRules, payees } from "./schema";
import { userError } from "../i18n/errors";

export function createCategoryGroup(database: BudgetDatabase, input: { name: string; isIncome: boolean }) {
  const name = input.name.trim();
  if (!name) throw userError("errors.category.groupName");
  database.db.insert(categoryGroups).values({ id: randomUUID(), name, isIncome: input.isIncome }).run();
}

export function createCategory(database: BudgetDatabase, input: { name: string; groupId: string }) {
  const { db } = database;
  const group = db.select().from(categoryGroups).where(eq(categoryGroups.id, input.groupId)).get();
  if (!group) throw userError("errors.category.chooseGroup");
  const name = input.name.trim();
  if (!name) throw userError("errors.category.categoryName");
  db.insert(categories).values({ id: randomUUID(), name, groupId: group.id, isIncome: group.isIncome }).run();
}

export function savePayeeRule(database: BudgetDatabase, payeeId: string, categoryId: string | null) {
  const { db } = database;
  if (!db.select().from(payees).where(eq(payees.id, payeeId)).get()) throw userError("errors.category.choosePayee");
  if (categoryId) db.insert(payeeRules).values({ payeeId, categoryId }).onConflictDoUpdate({ target: payeeRules.payeeId, set: { categoryId } }).run();
  else db.delete(payeeRules).where(eq(payeeRules.payeeId, payeeId)).run();
}
