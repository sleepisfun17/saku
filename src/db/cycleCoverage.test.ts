import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { shiftMonth } from "../domain/cycleEngine";
import { ensureCycleDates, ensureCycleMonths, openBudgetDatabase, readSettings } from ".";
import { budgetWorkspace, BudgetPeriodUnavailable, setAllocation } from "./budget";
import { saveLedgerEntry } from "./ledger";
import { accounts, categories, categoryGroups, contacts, payCycles, transactions } from "./schema";
import { saveSettings } from "./settings";
import { createUtang } from "./utang";

const today = "2026-12-02";

function transitionedBudget() {
  const database = openBudgetDatabase(":memory:");
  const { db } = database;
  db.insert(accounts).values({ id: "bank", name: "Bank", type: "checking" }).run();
  db.insert(categoryGroups).values({ id: "essential", name: "Essentials" }).run();
  db.insert(categories).values({ id: "food", groupId: "essential", name: "Food" }).run();
  const september = ensureCycleMonths(database, "2026-09", "2026-12").get("2026-09")!;
  setAllocation(database, september.id, "food", 100);
  saveSettings(database, { ...readSettings(database), paydayDay: 10 }, today);
  return { database, september };
}

describe("stored pay-cycle coverage", () => {
  it("uses stored inclusive boundaries for a backdated ledger transaction after a payday change", () => {
    const { database, september } = transitionedBudget();
    try {
      const id = saveLedgerEntry(database, { date: "2026-09-15", accountId: "bank", categoryId: "food",
        amount: -35, status: "uncleared", notes: "Backdated food" });
      expect(database.db.select().from(payCycles).where(eq(payCycles.nominalMonth, "2026-08")).get())
        .toMatchObject({ startDate: "2026-08-10", endDate: "2026-09-24" });
      expect(database.db.select().from(payCycles).where(eq(payCycles.id, september.id)).get()).toEqual(september);

      const beforeNavigation = budgetWorkspace(database, undefined, today);
      const august = budgetWorkspace(database, "2026-08", today, { includeActivity: true });
      expect(august).toMatchObject({ spent: 35, onBudgetBalance: -35, activityEntries: [{ id, amount: -35 }] });
      expect(beforeNavigation).toMatchObject({ onBudgetBalance: -35,
        rows: [{ categoryId: "food", carried: 65, activity: 0, available: 65 }] });
      expect(budgetWorkspace(database, undefined, today).rows).toEqual(beforeNavigation.rows);
    } finally { database.sqlite.close(); }
  });

  it("recovers an uncovered historical transaction before projecting its envelope", () => {
    const { database } = transitionedBudget();
    try {
      database.db.insert(transactions).values({ id: "legacy", accountId: "bank", categoryId: "food",
        date: "2026-09-15", amount: -35 }).run();
      const beforeNavigation = budgetWorkspace(database, undefined, today);
      expect(beforeNavigation).toMatchObject({ onBudgetBalance: -35, rows: [{ categoryId: "food", available: 65 }] });
      const august = budgetWorkspace(database, "2026-08", today, { includeActivity: true });
      expect(august.activityEntries).toMatchObject([{ id: "legacy", amount: -35 }]);
      expect(budgetWorkspace(database, undefined, today).rows).toEqual(beforeNavigation.rows);
    } finally { database.sqlite.close(); }
  });

  it("covers loan cash writes before the earliest stored cycle", () => {
    const { database } = transitionedBudget();
    try {
      const { db } = database;
      db.insert(contacts).values({ id: "person", name: "Person" }).run();
      const loan = createUtang(database, { accountId: "bank", contactId: "person", direction: "lent",
        title: "Backdated loan", date: "2026-09-24", principal: 40 });
      expect(loan.transactionId).toBeTruthy();
      expect(db.select().from(payCycles).where(eq(payCycles.nominalMonth, "2026-08")).get()?.endDate).toBe("2026-09-24");
      expect(budgetWorkspace(database, "2026-08", today)).toMatchObject({ utang: -40, onBudgetBalance: -40 });
    } finally { database.sqlite.close(); }
  });

  it("extends after a saved cycle using the stored closing boundary", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      const original = database.db.insert(payCycles).values({ nominalMonth: "2026-08", startDate: "2026-08-25",
        endDate: "2026-09-05" }).returning().get();
      const covered = ensureCycleDates(database, "2026-09-15");
      expect(covered.get(original.nominalMonth)).toEqual(original);
      expect(covered.get("2026-09")).toMatchObject({ startDate: "2026-09-06", endDate: "2026-10-24" });
    } finally { database.sqlite.close(); }
  });

  it("extends before a saved cycle when a shifted payday crosses the saved boundary", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      saveSettings(database, { ...readSettings(database), paydayDay: 31, weekendRule: "next_monday" }, "2024-09-10");
      const original = database.db.insert(payCycles).values({ nominalMonth: "2024-09", startDate: "2024-09-01",
        endDate: "2024-09-30" }).returning().get();
      const covered = ensureCycleDates(database, "2024-08-30");
      expect(covered.get(original.nominalMonth)).toEqual(original);
      expect(covered.get("2024-08")).toMatchObject({ startDate: "2024-08-31", endDate: "2024-08-31" });
      expect(covered.get("2024-07")).toMatchObject({ startDate: "2024-07-31", endDate: "2024-08-30" });
    } finally { database.sqlite.close(); }
  });

  it("bounds blank navigation while preserving persisted history and a 12-cycle comparison", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      const { db } = database;
      expect(() => budgetWorkspace(database, "0000-01", today)).toThrow(RangeError);
      expect(() => budgetWorkspace(database, "1900-01", today)).toThrow(BudgetPeriodUnavailable);
      expect(() => budgetWorkspace(database, "2099-12", today, { includeCalendar: true })).toThrow(BudgetPeriodUnavailable);
      expect(db.select().from(payCycles).all()).toEqual([]);

      const historical = ensureCycleMonths(database, "2015-04", "2015-04").get("2015-04")!;
      expect(budgetWorkspace(database, historical.nominalMonth, today).cycle).toEqual(historical);
      const comparison = budgetWorkspace(database, undefined, today, { visibleCycleCount: 12, cycleAlignment: "starting" });
      expect(comparison.visibleCycles).toHaveLength(12);
      expect(comparison.navigation.first).toBe(historical.nominalMonth);
      const edge = budgetWorkspace(database, comparison.navigation.last, today, { visibleCycleCount: 12, cycleAlignment: "starting" });
      expect(edge.visibleCycles).toHaveLength(12);
      expect(budgetWorkspace(database, edge.navigation.last, today, { visibleCycleCount: 12, cycleAlignment: "starting" }).navigation.last)
        .toBe(edge.navigation.last);
      const stored = db.select().from(payCycles).all();
      expect(() => budgetWorkspace(database, shiftMonth(edge.navigation.last, 1), today)).toThrow(BudgetPeriodUnavailable);
      expect(db.select().from(payCycles).all()).toEqual(stored);
    } finally { database.sqlite.close(); }
  });
});
