import { describe, expect, it } from "vitest";
import { openBudgetDatabase, readSettings } from ".";
import { accountForecast, recordCashPlan, removeCashPlan, saveCashPlan } from "./cashForecast";
import { projectCashBalance } from "../domain/cashForecast";
import { accounts, plannedCashEntries, transactions } from "./schema";
import { saveSettings } from "./settings";

describe("account forecast and planned entries", () => {
  it("uses real cycle dates, keeps today's balance separate and posts a plan only once", () => {
    const database = openBudgetDatabase(":memory:");
    const { db, sqlite } = database;
    try {
      const today = "2026-11-27";
      db.insert(accounts).values([{ id: "wallet", name: "Wallet", type: "cash" },
        { id: "other", name: "Other account", type: "checking" }]).run();
      accountForecast(database, "wallet", today);
      saveSettings(database, { ...readSettings(database), paydayDay: 10 }, today);
      db.insert(transactions).values([
        { id: "opening", accountId: "wallet", date: "2026-11-20", amount: 30000, status: "reconciled" },
        { id: "uncleared", accountId: "wallet", date: today, amount: -1000 },
        { id: "parent", accountId: "wallet", date: today, amount: -500, status: "cleared", isSplitParent: true },
        { id: "child", accountId: "wallet", date: today, amount: -500, status: "cleared", parentTransactionId: "parent" },
        { id: "forecast-expected", accountId: "wallet", date: "2026-12-09", amount: 5000 },
        { id: "later-ledger", accountId: "wallet", date: "2026-12-10", amount: -10000 },
        { id: "other-ledger", accountId: "other", date: today, amount: 500 },
      ]).run();

      const base = { accountId: "wallet", categoryId: null };
      const overdue = saveCashPlan(database, { ...base, title: "Overdue bill", dueDate: "2026-11-26", amount: -500 });
      const bill = saveCashPlan(database, { ...base, title: "Rent", dueDate: "2026-12-05", amount: -16000 });
      const later = saveCashPlan(database, { ...base, title: "Later", dueDate: "2026-12-10", amount: -700 });
      saveCashPlan(database, { ...base, id: bill, title: "Rent", dueDate: "2026-12-05", amount: -17000 });
      const before = accountForecast(database, "wallet", today).forecast!;
      expect(before.cycle).toMatchObject({ startDate: "2026-11-25", endDate: "2026-12-09" });
      expect(before).toMatchObject({ balance: 28500, clearedBalance: 29500 });
      expect(before.events.map(({ date, amount }) => [date, amount])).toEqual([
        ["2026-12-09", 5000], [today, -500], ["2026-12-05", -17000],
      ]);
      expect(before.plans.map(({ id }) => id)).toEqual([overdue, bill, later]);
      expect(projectCashBalance(before).projectedBalance).toBe(16000);
      expect(db.select().from(transactions).all()).toHaveLength(7);

      const recorded = recordCashPlan(database, overdue, today);
      expect(recordCashPlan(database, overdue, today)).toBe(recorded);
      expect(db.select().from(transactions).all()).toHaveLength(8);
      const after = accountForecast(database, "wallet", today).forecast!;
      expect(after.balance).toBe(28000);
      expect(after.plans.map(({ id }) => id)).toEqual([bill, later]);
      expect(projectCashBalance(after).projectedBalance).toBe(16000);
      expect(() => removeCashPlan(database, overdue)).toThrow(/no longer available/);

      removeCashPlan(database, later);
      expect(db.select().from(plannedCashEntries).all()).toHaveLength(2);
      expect(() => saveCashPlan(database, { ...base, title: "Invalid", dueDate: today, amount: 0.1 })).toThrow(/integer/);
    } finally {
      sqlite.close();
    }
  });
});
