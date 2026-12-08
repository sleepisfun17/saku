import { eq, ne } from "drizzle-orm";
import { readSettings, type BudgetDatabase } from ".";
import { accounts, actualAllocations, budgetAllocations, categories, cycleSettings, transactions } from "./schema";

export const setupSteps = ["settings", "account", "categories", "assign", "transaction"] as const;
export type SetupStep = (typeof setupSteps)[number];

// Each step stays done once its data exists, so an established budget never sees the checklist again,
// even at the start of a pay cycle with nothing assigned yet.
export function setupProgress(database: BudgetDatabase) {
  const { db } = database;
  const settings = readSettings(database);
  const has = (row: unknown) => Boolean(row);
  const done: Record<SetupStep, boolean> = {
    settings: settings.settingsReviewed,
    account: has(db.select({ id: accounts.id }).from(accounts).limit(1).get()),
    categories: has(db.select({ id: categories.id }).from(categories).where(eq(categories.isIncome, false)).limit(1).get()),
    // Budgets imported from Actual keep their original assignments in actual_allocations.
    assign: has(db.select({ id: budgetAllocations.categoryId }).from(budgetAllocations).where(ne(budgetAllocations.amount, 0)).limit(1).get())
      || has(db.select({ id: actualAllocations.categoryId }).from(actualAllocations).where(ne(actualAllocations.amount, 0)).limit(1).get()),
    transaction: has(db.select({ id: transactions.id }).from(transactions).where(ne(transactions.kind, "opening_balance")).limit(1).get()),
  };
  const steps = setupSteps.map((key) => ({ key, done: done[key] }));
  return { steps, complete: steps.every(({ done }) => done), dismissed: settings.setupDismissed };
}

export function setSetupDismissed({ db }: BudgetDatabase, dismissed: boolean) {
  db.update(cycleSettings).set({ setupDismissed: dismissed }).where(eq(cycleSettings.id, 1)).run();
}
