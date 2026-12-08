import { describe, expect, it } from "vitest";
import { openBudgetDatabase } from ".";
import { createCategory, createCategoryGroup } from "./categories";
import { createLedgerAccount, saveLedgerEntry } from "./ledger";
import { setAllocation } from "./budget";
import { ensureCycleDates } from ".";
import { saveSettings } from "./settings";
import { readSettings } from ".";
import { actualAllocations, categoryGroups, categories } from "./schema";
import { setSetupDismissed, setupProgress } from "./setup";

const today = "2026-12-08";
const done = (database: ReturnType<typeof openBudgetDatabase>) =>
  Object.fromEntries(setupProgress(database).steps.map(({ key, done }) => [key, done]));

describe("setup progress", () => {
  it("starts empty and tracks each step", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      expect(setupProgress(database)).toMatchObject({ complete: false, dismissed: false });
      expect(done(database)).toEqual({ settings: false, account: false, categories: false, assign: false, transaction: false });

      const settings = readSettings(database);
      saveSettings(database, { ...settings }, today);
      expect(done(database).settings).toBe(true);

      const accountId = createLedgerAccount(database, { name: "Wallet", type: "cash", onBudget: true }, { date: "2026-12-01", amount: 100000 });
      expect(done(database)).toMatchObject({ account: true, transaction: false });

      createCategoryGroup(database, { name: "Living", isIncome: false });
      const groupId = database.db.select().from(categoryGroups).get()!.id;
      createCategory(database, { name: "Food", groupId });
      const categoryId = database.db.select().from(categories).get()!.id;
      expect(done(database).categories).toBe(true);

      const cycle = [...ensureCycleDates(database, today).values()].find(({ startDate, endDate }) => startDate <= today && today <= endDate)!;
      setAllocation(database, cycle.id, categoryId, 0);
      expect(done(database).assign).toBe(false);
      setAllocation(database, cycle.id, categoryId, 5000);
      expect(done(database).assign).toBe(true);

      saveLedgerEntry(database, { accountId, date: today, amount: -300, payeeName: "Market", categoryId, notes: "", status: "cleared" });
      expect(setupProgress(database)).toMatchObject({ complete: true });
    } finally { database.sqlite.close(); }
  });

  it("keeps the assign step done when only an earlier cycle has assignments", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      createCategoryGroup(database, { name: "Living", isIncome: false });
      const groupId = database.db.select().from(categoryGroups).get()!.id;
      createCategory(database, { name: "Food", groupId });
      const categoryId = database.db.select().from(categories).get()!.id;
      const cycles = [...ensureCycleDates(database, "2026-10-01", "2027-01-31").values()];
      const past = cycles.find(({ startDate, endDate }) => startDate <= "2026-10-31" && "2026-10-31" <= endDate)!;
      setAllocation(database, past.id, categoryId, 5000);
      expect(done(database).assign).toBe(true);
    } finally { database.sqlite.close(); }
  });

  it("counts assignments imported from Actual Budget", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      createCategoryGroup(database, { name: "Living", isIncome: false });
      const groupId = database.db.select().from(categoryGroups).get()!.id;
      createCategory(database, { name: "Food", groupId });
      const categoryId = database.db.select().from(categories).get()!.id;
      const cycle = [...ensureCycleDates(database, today).values()][0];
      database.db.insert(actualAllocations).values({ externalId: "actual-1", cycleId: cycle.id, categoryId, amount: 5000 }).run();
      expect(done(database).assign).toBe(true);
    } finally { database.sqlite.close(); }
  });

  it("remembers dismissal", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      setSetupDismissed(database, true);
      expect(setupProgress(database).dismissed).toBe(true);
      setSetupDismissed(database, false);
      expect(setupProgress(database).dismissed).toBe(false);
    } finally { database.sqlite.close(); }
  });
});
