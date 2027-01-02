import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { ensureCycleMonths, openBudgetDatabase, readSettings } from ".";
import { budgetWorkspace, defaultComparisonCount, setAllocation } from "./budget";
import { accounts, actualAllocationReferences, actualAllocations, budgetAllocations, categories, categoryGroups, categoryRuleHistory, categoryRules,
  contacts, payCycles, payeeRules, payees, transactions, utangPayments, utangRecords } from "./schema";
import { saveCategoryRule, saveSettings } from "./settings";
import { ledgerAccounts, saveLedgerEntry } from "./ledger";
import { accountUtangLoans, repayAccountUtang, saveUtangAccount, unlinkUtangAccount } from "./accountUtang";
import { createUtang, logUtangPayment } from "./utang";

function fixture() {
  const database = openBudgetDatabase(":memory:");
  const { db } = database;
  db.insert(accounts).values([{ id: "a", name: "Bank", type: "checking" },
    { id: "b", name: "Wallet", type: "cash" }, { id: "c", name: "Savings", type: "savings", onBudget: false }]).run();
  db.insert(categoryGroups).values({ id: "living", name: "Living" }).run();
  db.insert(categories).values([{ id: "food", name: "Food", groupId: "living" }, { id: "bills", name: "Bills", groupId: "living" },
    { id: "fun", name: "Fun", groupId: "living" }]).run();
  db.insert(categoryRules).values([{ categoryId: "food", rolloverMode: "carry_over" },
    { categoryId: "bills", rolloverMode: "reset_zero" }, { categoryId: "fun", rolloverMode: "sweep_to_category", sweepTargetId: "food" }]).run();
  db.insert(contacts).values({ id: "person", name: "Person" }).run();
  return database;
}

describe("cycle persistence and reporting", () => {
  it("counts cash once, splits by child, and distinguishes rollovers, loan cash and transfers", () => {
    const database = fixture();
    const { db, sqlite } = database;
    try {
      const march = ensureCycleMonths(database, "2025-03", "2025-04").get("2025-03")!;
      setAllocation(database, march.id, "food", 600);
      setAllocation(database, march.id, "bills", 200);
      setAllocation(database, march.id, "fun", 100);
      db.insert(payees).values({ id: "market", name: "Market" }).run();
      db.insert(transactions).values([
        { id: "salary", accountId: "a", date: "2025-03-25", amount: 1000 },
        { id: "root", accountId: "a", date: "2025-04-24", amount: -200, isSplitParent: true, payeeId: "market" },
        { id: "first", accountId: "a", date: "2025-04-24", amount: -150, categoryId: "food", parentTransactionId: "root" },
        { id: "second", accountId: "a", date: "2025-04-24", amount: -50, categoryId: "bills", parentTransactionId: "root" },
        { id: "incoming", accountId: "b", date: "2025-04-24", amount: 50, kind: "transfer" },
        { id: "outgoing", accountId: "a", date: "2025-04-24", amount: -50, kind: "transfer", transferTransactionId: "incoming", categoryId: "fun" },
        { id: "off", accountId: "c", date: "2025-04-24", amount: -90, categoryId: "food" },
        { id: "new", accountId: "a", date: "2025-04-25", amount: 300 },
      ]).run();
      db.update(transactions).set({ transferTransactionId: "outgoing" }).where(eq(transactions.id, "incoming")).run();
      createUtang(database, { contactId: "person", date: "2025-04-24", principal: 40, direction: "lent", title: "Tickets", accountId: "a" });
      const before = budgetWorkspace(database, "2025-03", "2025-04-24", { includeActivity: true });
      expect(before.cycle).toMatchObject({ startDate: "2025-03-25", endDate: "2025-04-24" });
      expect(before).toMatchObject({ onBudgetBalance: 760, available: 60, spent: 200, income: 1000, utang: -40 });
      expect(before.activityEntries).toMatchObject([
        { id: "first", amount: -150, categoryId: "food", parentTransactionId: "root", accountName: "Bank", payeeName: "Market" },
        { id: "second", amount: -50, categoryId: "bills", parentTransactionId: "root" },
      ]);
      expect(before.spendingByCategory).toEqual(new Map([["food", 150], ["bills", 50]]));
      const after = budgetWorkspace(database, undefined, "2025-04-25");
      expect(after.currentMonth).toBe("2025-04");
      expect(after).toMatchObject({ onBudgetBalance: 1060, available: 510, spent: 0, income: 300, utang: 0 });
      expect(after.rows.find(({ categoryId }) => categoryId === "food")?.carried).toBe(550);
      expect(after.rows.find(({ categoryId }) => categoryId === "bills")?.carried).toBe(0);
    } finally {
      sqlite.close();
    }
  });

  it("rejects fractional stored amounts, even when bypassing domain entry points", () => {
    const database = fixture();
    try {
      expect(() => database.sqlite.prepare("INSERT INTO transactions (id, account_id, date, amount) VALUES (?, ?, ?, ?)")
        .run("bad", "a", "2025-04-24", 1.5)).toThrow(/valid_transaction_amount/);
    } finally {
      database.sqlite.close();
    }
  });

  it("compares adjacent cycles using the same activity and rollover as the single-cycle view", () => {
    const database = fixture();
    const { db, sqlite } = database;
    try {
      const months = ensureCycleMonths(database, "2025-03", "2025-05");
      setAllocation(database, months.get("2025-03")!.id, "food", 100);
      setAllocation(database, months.get("2025-04")!.id, "food", 60);
      setAllocation(database, months.get("2025-05")!.id, "food", 30);
      db.insert(transactions).values([
        { id: "income", accountId: "a", date: "2025-03-25", amount: 400 },
        { id: "previous", accountId: "a", date: "2025-04-24", amount: -10, categoryId: "food" },
        { id: "selected", accountId: "a", date: "2025-04-25", amount: -20, categoryId: "food" },
        { id: "next", accountId: "a", date: "2025-05-25", amount: -40, categoryId: "food" },
      ]).run();

      const today = "2025-04-28";
      const budget = budgetWorkspace(database, undefined, today, { visibleCycleCount: defaultComparisonCount });
      expect(budget.cycle.nominalMonth).toBe("2025-04");
      expect(budget.history.at(-1)?.cycle.nominalMonth).toBe("2025-04");
      expect(budget.daily.map(({ date }) => date)).toEqual(["2025-04-25"]);
      expect(budget.visibleCycles.map(({ cycle, available }) => [cycle.nominalMonth, available])).toEqual([
        ["2025-03", 300], ["2025-04", 240], ["2025-05", 210],
      ]);
      expect(budget.visibleCycles.map(({ rows }) => rows.find(({ categoryId }) => categoryId === "food"))).toMatchObject([
        { budgeted: 100, activity: -10, available: 90, carried: 0 },
        { budgeted: 60, activity: -20, available: 130, carried: 90 },
        { budgeted: 30, activity: -40, available: 120, carried: 130 },
      ]);
      for (const report of budget.visibleCycles) {
        const single = budgetWorkspace(database, report.cycle.nominalMonth, today);
        expect(single.visibleCycles).toEqual([report]);
      }
    } finally {
      sqlite.close();
    }
  });

  it.each([[2, "2026-10", "2026-11"], [12, "2026-05", "2027-04"]])(
    "shows %i contiguous pay cycles around the selected cycle", (count, firstMonth, lastMonth) => {
      const database = fixture();
      try {
        const today = "2026-11-30";
        saveSettings(database, { ...readSettings(database), paydayDay: 10, weekendRule: "previous_friday" }, today, "all");
        const single = budgetWorkspace(database, undefined, today);
        const comparison = budgetWorkspace(database, undefined, today, { visibleCycleCount: count });
        const visible = comparison.visibleCycles;
        expect(visible).toHaveLength(count);
        expect(visible[0].cycle.nominalMonth).toBe(firstMonth);
        expect(visible.at(-1)?.cycle.nominalMonth).toBe(lastMonth);
        expect(visible.find(({ cycle }) => cycle.id === single.cycle.id)).toEqual(single.visibleCycles[0]);
        expect(visible.every(({ rows }) => rows.length === single.rows.length)).toBe(true);
      } finally {
        database.sqlite.close();
      }
    },
  );

  it.each([
    ["ending", ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10"]],
    ["centered", ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]],
    ["starting", ["2026-10", "2026-11", "2026-12", "2027-01", "2027-02"]],
  ] as const)("places five cycles %s at a selected historical payday", (cycleAlignment, months) => {
    const database = fixture();
    try {
      const today = "2026-11-30";
      saveSettings(database, { ...readSettings(database), paydayDay: 10, weekendRule: "previous_friday" }, today, "all");
      const comparison = budgetWorkspace(database, "2026-10", today, { visibleCycleCount: 5, cycleAlignment });
      expect(comparison.currentMonth).toBe("2026-11");
      expect(comparison.cycle).toMatchObject({ nominalMonth: "2026-10", startDate: "2026-10-09", endDate: "2026-11-09" });
      expect(comparison.visibleCycles.map(({ cycle }) => cycle.nominalMonth)).toEqual(months);
      expect(comparison.cycles.some(({ nominalMonth }) => nominalMonth === "2026-10")).toBe(true);
    } finally {
      database.sqlite.close();
    }
  });

  it("reports the income of each pay cycle and calendar month", () => {
    const database = fixture();
    try {
      const today = "2026-11-15";
      saveSettings(database, { ...readSettings(database), paydayDay: 10 }, today, "all");
      database.db.insert(transactions).values([
        { id: "early", accountId: "a", date: "2026-11-05", amount: 300 },
        { id: "salary", accountId: "a", date: "2026-11-10", amount: 2000 },
        { id: "refund", accountId: "a", date: "2026-11-12", amount: 40, categoryId: "food" },
        { id: "next-month", accountId: "a", date: "2026-12-02", amount: 500 },
        { id: "off-budget", accountId: "c", date: "2026-11-12", amount: 900 },
      ]).run();
      const budget = budgetWorkspace(database, "2026-11", today, { includeCalendar: true, visibleCycleCount: 2, cycleAlignment: "ending" });
      expect(budget.income).toBe(2500);
      expect(budget.visibleCycles.map(({ income }) => income)).toEqual([300, 2500]);
      expect(budget.calendar?.income).toBe(2300);
    } finally {
      database.sqlite.close();
    }
  });

  it("compares the current calendar month against the matching payday cycle and retains imported assignments", () => {
    const database = fixture();
    const { db, sqlite } = database;
    try {
      const today = "2026-11-05";
      saveSettings(database, { ...readSettings(database), paydayDay: 10 }, today, "all");
      const november = ensureCycleMonths(database, "2026-10", "2026-12").get("2026-11")!;
      db.insert(actualAllocations).values([{ externalId: "first-food", cycleId: november.id, categoryId: "food", amount: 700 },
        { externalId: "second-food", cycleId: november.id, categoryId: "food", amount: 100 }]).run();
      setAllocation(database, november.id, "food", 900);
      db.insert(transactions).values([
        { id: "prior-month", accountId: "a", date: "2026-10-31", amount: -800, categoryId: "food" },
        { id: "early-november", accountId: "a", date: "2026-11-01", amount: -120, categoryId: "food" },
        { id: "split", accountId: "a", date: "2026-11-10", amount: -200, isSplitParent: true },
        { id: "split-food", accountId: "a", date: "2026-11-10", amount: -150, parentTransactionId: "split", categoryId: "food" },
        { id: "split-bills", accountId: "a", date: "2026-11-10", amount: -50, parentTransactionId: "split", categoryId: "bills" },
        { id: "off-budget", accountId: "c", date: "2026-11-11", amount: -50, categoryId: "food" },
        { id: "refund", accountId: "a", date: "2026-11-30", amount: 30, categoryId: "food" },
        { id: "last-pay-cycle-day", accountId: "a", date: "2026-12-09", amount: -80, categoryId: "food" },
        { id: "next-pay-cycle", accountId: "a", date: "2026-12-10", amount: -170, categoryId: "food" },
      ]).run();

      const comparison = budgetWorkspace(database, undefined, today, { includeCalendar: true, includeActivity: true });
      expect(comparison.currentMonth).toBe("2026-10");
      expect(comparison.cycle).toMatchObject({ id: november.id, startDate: "2026-11-10", endDate: "2026-12-09" });
      expect(comparison.calendar).toMatchObject({ nominalMonth: "2026-11", startDate: "2026-11-01", endDate: "2026-11-30" });
      expect(comparison.calendar?.rows.find(({ categoryId }) => categoryId === "food")).toMatchObject({ budgeted: 900, carried: -800, activity: -240, available: -140 });
      expect(comparison.calendar?.rows.find(({ categoryId }) => categoryId === "bills")?.activity).toBe(-50);
      expect(comparison.calendar?.imported.get("food")).toBe(800);
      expect(comparison.calendar).toMatchObject({ budgeted: 900, spent: 290, available: -900 });
      expect(comparison.rows.find(({ categoryId }) => categoryId === "food")).toMatchObject({ budgeted: 900, activity: -200 });
      expect(comparison.activityEntries.map(({ id, amount }) => [id, amount])).toEqual([
        ["early-november", -120], ["split-bills", -50], ["split-food", -150], ["refund", 30],
      ]);
      const cycleDetails = budgetWorkspace(database, "2026-11", today, { includeActivity: true });
      expect(cycleDetails.activityEntries.map(({ id, amount }) => [id, amount])).toEqual([
        ["split-bills", -50], ["split-food", -150], ["refund", 30], ["last-pay-cycle-day", -80],
      ]);
      expect(budgetWorkspace(database, "2026-11", today).rows).toEqual(comparison.rows);
      expect(readSettings(database).paydayDay).toBe(10);
      expect(db.select().from(payCycles).where(eq(payCycles.id, november.id)).get()).toEqual(november);

      saveSettings(database, { ...readSettings(database), paydayDay: 1 }, today, "all");
      const firstOfMonth = budgetWorkspace(database, "2026-11", today);
      expect(firstOfMonth).toMatchObject({ spent: comparison.calendar?.spent, available: comparison.calendar?.available });
      for (const row of comparison.calendar!.rows) {
        expect(firstOfMonth.rows.find(({ categoryId }) => categoryId === row.categoryId)).toMatchObject(row);
      }
    } finally {
      sqlite.close();
    }
  });

  it("includes the last calendar day when a weekend shift puts it in the next payday cycle", () => {
    const database = fixture();
    try {
      const today = "2026-07-28";
      saveSettings(database, { ...readSettings(database), paydayDay: 1, weekendRule: "previous_friday" }, today, "all");
      database.db.insert(transactions).values({ id: "end-of-month", accountId: "a", date: "2026-07-31", amount: -80, categoryId: "food" }).run();
      const comparison = budgetWorkspace(database, "2026-07", today, { includeCalendar: true });
      expect(comparison.cycle.endDate).toBe("2026-07-30");
      expect(comparison.calendar?.rows.find(({ categoryId }) => categoryId === "food")?.activity).toBe(-80);
      expect(comparison.rows.find(({ categoryId }) => categoryId === "food")?.activity).toBe(0);
    } finally {
      database.sqlite.close();
    }
  });

  it("compares consecutive calendar months with the same activity, carryover and imported amounts as their individual views", () => {
    const database = fixture();
    const { db, sqlite } = database;
    try {
      const today = "2026-11-05";
      saveSettings(database, { ...readSettings(database), paydayDay: 10 }, today, "all");
      const months = ensureCycleMonths(database, "2026-09", "2026-12");
      db.insert(actualAllocations).values([
        { externalId: "sep-food", cycleId: months.get("2026-09")!.id, categoryId: "food", amount: 100 },
        { externalId: "oct-food", cycleId: months.get("2026-10")!.id, categoryId: "food", amount: 80 },
        { externalId: "nov-food", cycleId: months.get("2026-11")!.id, categoryId: "food", amount: 250 },
      ]).run();
      setAllocation(database, months.get("2026-11")!.id, "food", 200);
      db.insert(transactions).values([
        { id: "pay", accountId: "a", date: "2026-09-10", amount: 1000 },
        { id: "sep", accountId: "a", date: "2026-09-30", amount: -20, categoryId: "food" },
        { id: "oct-early", accountId: "a", date: "2026-10-03", amount: -30, categoryId: "food" },
        { id: "oct-late", accountId: "a", date: "2026-10-31", amount: -120, categoryId: "food" },
        { id: "nov", accountId: "a", date: "2026-11-02", amount: -35, categoryId: "food" },
        { id: "refund", accountId: "a", date: "2026-11-15", amount: 10, categoryId: "food" },
        { id: "dec", accountId: "a", date: "2026-12-01", amount: -45, categoryId: "food" },
      ]).run();

      const comparison = budgetWorkspace(database, undefined, today, { includeCalendar: true, visibleCycleCount: 3, includeActivity: true });
      expect(comparison.currentMonth).toBe("2026-10");
      expect(comparison.calendar?.nominalMonth).toBe("2026-11");
      expect(comparison.visibleCalendarMonths.map(({ nominalMonth }) => nominalMonth)).toEqual(["2026-10", "2026-11", "2026-12"]);
      expect(comparison.visibleCalendarMonths.map(({ rows }) => rows.find(({ categoryId }) => categoryId === "food"))).toMatchObject([
        { carried: 80, budgeted: 80, activity: -150, available: 10 },
        { carried: 10, budgeted: 200, activity: -25, available: 185 },
        { carried: 185, budgeted: 0, activity: -45, available: 140 },
      ]);
      expect(comparison.visibleCalendarMonths.map(({ imported }) => imported.get("food"))).toEqual([80, 250, undefined]);
      expect(comparison.activityEntries.map(({ id }) => id)).toEqual(["nov", "refund"]);
      for (const month of comparison.visibleCalendarMonths) {
        expect(budgetWorkspace(database, month.nominalMonth, today, { includeCalendar: true }).calendar).toEqual(month);
      }
    } finally {
      sqlite.close();
    }
  });

  it("retains completed cycle boundaries and carries the old category rule across their close", () => {
    const database = fixture();
    const { db, sqlite } = database;
    try {
      const months = ensureCycleMonths(database, "2025-02", "2025-06");
      setAllocation(database, months.get("2025-02")!.id, "food", 40);
      setAllocation(database, months.get("2025-04")!.id, "food", 25);
      const settings = readSettings(database);
      saveSettings(database, { ...settings, paydayDay: 1, weekendRule: "previous_friday" }, "2025-04-02");
      const readCycle = (month: string) => db.select().from(payCycles).where(eq(payCycles.nominalMonth, month)).get();
      expect(readCycle("2025-02")).toEqual(months.get("2025-02"));
      expect(readCycle("2025-03")).toMatchObject({ startDate: "2025-03-25", endDate: "2025-04-02" });
      expect(readCycle("2025-04")).toMatchObject({ id: months.get("2025-04")!.id, startDate: "2025-04-03", endDate: "2025-04-30" });
      const rule = db.select().from(categoryRules).where(eq(categoryRules.categoryId, "food")).get()!;
      saveCategoryRule(database, { ...rule, rolloverMode: "reset_zero" }, "2025-04-02");
      const selectFood = (month: string) => budgetWorkspace(database, month, "2025-04-02").rows.find(({ categoryId }) => categoryId === "food");
      expect(selectFood("2025-02")?.rolloverMode).toBe("carry_over");
      expect(selectFood("2025-03")).toMatchObject({ rolloverMode: "reset_zero", carried: 40 });
      expect(selectFood("2025-04")).toMatchObject({ budgeted: 25, carried: 0 });
      expect(() => saveSettings(database, { ...settings, currencyDecimals: 2 }, "2025-04-02")).toThrow(/precision/);
    } finally {
      sqlite.close();
    }
  });

  it("keeps cycle dates contiguous if two newly configured paydays have already passed", () => {
    const database = fixture();
    const { db, sqlite } = database;
    try {
      const settings = readSettings(database);
      saveSettings(database, { ...settings, paydayDay: 31, weekendRule: "next_monday" }, "2022-05-01");
      ensureCycleMonths(database, "2022-03", "2022-06");
      saveSettings(database, { ...settings, paydayDay: 1, weekendRule: "previous_friday" }, "2022-05-01");
      expect(db.select().from(payCycles).where(eq(payCycles.nominalMonth, "2022-04")).get()).toMatchObject({ startDate: "2022-05-02", endDate: "2022-05-02" });
      expect(db.select().from(payCycles).where(eq(payCycles.nominalMonth, "2022-05")).get()).toMatchObject({ startDate: "2022-05-03", endDate: "2022-05-31" });
    } finally {
      sqlite.close();
    }
  });

  it("rebuilds completed and current cycles in place and recalculates reports on the saved schedule", () => {
    const database = fixture();
    const { db, sqlite } = database;
    try {
      const months = ensureCycleMonths(database, "2026-10", "2027-01");
      const octoberId = months.get("2026-10")!.id;
      const novemberId = months.get("2026-11")!.id;
      setAllocation(database, novemberId, "food", 100);
      db.insert(actualAllocations).values({ externalId: "imported", cycleId: octoberId, categoryId: "food", amount: 50 }).run();
      db.insert(actualAllocationReferences).values({ externalId: "reference", cycleId: novemberId,
        sourceAmount: 100, sourceCarryover: false, reason: "missing_category" }).run();
      db.insert(transactions).values([
        { id: "opening", accountId: "a", date: "2026-10-05", amount: 200, kind: "opening_balance" },
        { id: "earlier", accountId: "a", date: "2026-11-09", amount: -5, categoryId: "food" },
        { id: "moves-cycles", accountId: "a", date: "2026-11-10", amount: -25, categoryId: "food" },
        { id: "same-cycle", accountId: "a", date: "2026-11-25", amount: -15, categoryId: "food" },
        { id: "next-cycle", accountId: "a", date: "2026-12-10", amount: -7, categoryId: "food" },
      ]).run();
      const today = "2026-11-27";
      const categoryRule = db.select().from(categoryRules).where(eq(categoryRules.categoryId, "food")).get()!;
      saveCategoryRule(database, { ...categoryRule, rolloverMode: "reset_zero" }, today);
      saveSettings(database, { ...readSettings(database), paydayDay: 10, weekendRule: "previous_friday" }, today);
      expect(budgetWorkspace(database, undefined, today)).toMatchObject({ cycle: { startDate: "2026-11-25", endDate: "2026-12-09" }, spent: 15 });

      const settings = readSettings(database);
      saveSettings(database, settings, today, "all");
      const rebuilt = budgetWorkspace(database, undefined, today);
      expect(rebuilt).toMatchObject({ cycle: { id: novemberId, startDate: "2026-11-10", endDate: "2026-12-09" }, spent: 40, budgeted: 100 });
      expect(db.select().from(payCycles).where(eq(payCycles.id, octoberId)).get()).toMatchObject({ startDate: "2026-10-09", endDate: "2026-11-09" });
      expect(db.select().from(payCycles).where(eq(payCycles.nominalMonth, "2026-12")).get()).toMatchObject({ startDate: "2026-12-10", endDate: "2027-01-07" });
      expect(db.select().from(payCycles).where(eq(payCycles.nominalMonth, "2026-09")).get()).toMatchObject({ endDate: "2026-10-08" });
      expect(db.select().from(budgetAllocations).get()).toMatchObject({ cycleId: novemberId, amount: 100 });
      expect(db.select().from(actualAllocations).get()).toMatchObject({ cycleId: octoberId, amount: 50 });
      expect(db.select().from(actualAllocationReferences).get()).toMatchObject({ cycleId: novemberId });
      expect(db.select().from(categoryRuleHistory).get()).toMatchObject({ endingBefore: "2026-11-10", rolloverMode: "carry_over" });
      expect(db.select().from(transactions).where(eq(transactions.id, "moves-cycles")).get()).toMatchObject({ date: "2026-11-10", amount: -25 });

      const savedCycles = db.select().from(payCycles).all();
      saveSettings(database, settings, today, "all");
      expect(db.select().from(payCycles).all()).toEqual(savedCycles);
    } finally {
      sqlite.close();
    }
  });
});

describe("ledger writes", () => {
  it("applies payee rules, validates balanced splits and keeps account transfers paired", () => {
    const database = fixture();
    const { db, sqlite } = database;
    try {
      db.insert(payees).values({ id: "market", name: "Market" }).run();
      db.insert(payeeRules).values({ payeeId: "market", categoryId: "food" }).run();
      const common = { accountId: "a", date: "2025-03-25", notes: "", status: "cleared" as const };
      const entry = saveLedgerEntry(database, { ...common, amount: -25, payeeName: "market" });
      expect(db.select().from(transactions).where(eq(transactions.id, entry)).get()?.categoryId).toBe("food");
      const split = [{ amount: -10, categoryId: "food", notes: "" }, { amount: -20, categoryId: "bills", notes: "" }];
      expect(() => saveLedgerEntry(database, { ...common, amount: -25, splits: split })).toThrow(/add up/);
      const parent = saveLedgerEntry(database, { ...common, amount: -30, splits: split });
      expect(db.select().from(transactions).where(eq(transactions.parentTransactionId, parent)).all()).toHaveLength(2);
      const transfer = saveLedgerEntry(database, { ...common, amount: -10, transferAccountId: "b" });
      const incoming = db.select().from(transactions).where(eq(transactions.transferTransactionId, transfer)).get()!;
      expect(incoming).toMatchObject({ amount: 10, accountId: "b" });
      saveLedgerEntry(database, { ...common, id: transfer, amount: -12, transferAccountId: "b", status: "reconciled" });
      expect(db.select().from(transactions).where(eq(transactions.id, incoming.id)).get()).toMatchObject({ amount: 12, status: "cleared" });
      expect(ledgerAccounts(database).find(({ id }) => id === "a")?.balance).toBe(-67);
    } finally {
      sqlite.close();
    }
  });
});

describe("utang ledger integration", () => {
  it("charges imported loan transfers to their envelopes in both views and reports them as Utang in payday analytics", () => {
    const database = fixture();
    const { db, sqlite } = database;
    try {
      const date = "2025-03-25";
      const march = ensureCycleMonths(database, "2025-03", "2025-04").get("2025-03")!;
      setAllocation(database, march.id, "food", 200);
      saveUtangAccount(database, { accountId: "c", contactId: "person", direction: "borrowed" });
      db.insert(transactions).values([
        { id: "wallet-cash", accountId: "a", date, amount: 400, kind: "opening_balance" },
        { id: "loan-original", accountId: "c", date, amount: -200, kind: "opening_balance" },
        { id: "destination", accountId: "c", date, amount: 40, kind: "transfer" },
        { id: "imported", externalId: "source-transfer", accountId: "a", date, amount: -40, kind: "transfer",
          transferTransactionId: "destination", categoryId: "food" },
      ]).run();
      saveLedgerEntry(database, { accountId: "a", transferAccountId: "c", date, amount: -20,
        categoryId: "food", notes: "Payment entered in Saku", status: "cleared" });

      const marchReport = budgetWorkspace(database, "2025-03", date, { includeCalendar: true, includeActivity: true });
      expect(marchReport).toMatchObject({ spent: 0, utang: -60, onBudgetBalance: 340, available: 180 });
      expect(marchReport.spendingByCategory.size).toBe(0);
      expect(marchReport.rows.find(({ categoryId }) => categoryId === "food"))
        .toMatchObject({ activity: -40, available: 160 });
      expect(marchReport.calendar).toMatchObject({ spent: 40, available: 180 });
      expect(marchReport.calendar?.rows.find(({ categoryId }) => categoryId === "food"))
        .toMatchObject({ activity: -40, available: 160 });
      expect(marchReport.activityEntries).toMatchObject([{ id: "imported", amount: -40, payeeName: "Transfer · Savings" }]);
      expect(budgetWorkspace(database, "2025-03", date, { includeActivity: true }).activityEntries).toEqual(marchReport.activityEntries);
      const aprilReport = budgetWorkspace(database, "2025-04", date, { includeCalendar: true });
      expect(aprilReport.rows.find(({ categoryId }) => categoryId === "food"))
        .toMatchObject({ carried: 160, activity: 0, available: 160 });
      expect(aprilReport.calendar?.rows.find(({ categoryId }) => categoryId === "food"))
        .toMatchObject({ carried: 160, activity: 0, available: 160 });
    } finally {
      sqlite.close();
    }
  });

  it("atomically records repayments with an optional account and rejects overpayment before a ledger change", () => {
    const database = fixture();
    const { db, sqlite } = database;
    try {
      const loan = createUtang(database, { contactId: "person", date: "2025-04-23", principal: 150, direction: "borrowed",
        title: "Lunch", accountId: "b" });
      const payment = logUtangPayment(database, { recordId: loan.id, amount: 50, date: "2025-04-24", accountId: "a" });
      expect(db.select().from(transactions).where(eq(transactions.id, payment.transactionId!)).get()).toMatchObject({
        amount: -50, accountId: "a", categoryId: null, kind: "utang",
      });
      expect(db.select().from(utangRecords).get()).toMatchObject({ remainingAmount: 100, status: "partial" });
      expect(() => logUtangPayment(database, { recordId: loan.id, amount: 101, date: "2025-04-24", accountId: "a" })).toThrow();
      expect(() => logUtangPayment(database, { recordId: loan.id, amount: 100, date: "2025-04-24", accountId: "missing" })).toThrow();
      expect(db.select().from(utangPayments).all()).toHaveLength(1);
      expect(db.select().from(transactions).all().map(({ amount }) => amount)).toEqual([150, -50]);
      const settle = logUtangPayment(database, { recordId: loan.id, amount: 100, date: "2025-04-24" });
      expect(settle.transactionId).toBeNull();
      expect(db.select().from(utangRecords).get()).toMatchObject({ remainingAmount: 0, status: "settled" });
    } finally {
      sqlite.close();
    }
  });

  it("tracks one borrowed balance per account and credits repayments through existing ledger transfers", () => {
    const database = fixture();
    const { db, sqlite } = database;
    try {
      const date = "2025-03-25";
      db.insert(transactions).values([
        { id: "loan-original", accountId: "c", date, amount: -200, kind: "opening_balance" },
        { id: "wallet-cash", accountId: "a", date, amount: 400, kind: "opening_balance" },
      ]).run();
      const first = saveLedgerEntry(database, { accountId: "a", transferAccountId: "c", date, amount: -40,
        categoryId: "food", notes: "First payment", status: "cleared" });
      const priorLedger = db.select().from(transactions).all();
      const spec = { accountId: "c", contactId: "person", direction: "borrowed" as const };
      saveUtangAccount(database, spec);
      saveUtangAccount(database, { ...spec, dueDate: "2025-04-25" });
      expect(db.select().from(transactions).all()).toEqual(priorLedger);
      expect(accountUtangLoans(database)).toMatchObject([{ direction: "borrowed", principalAmount: 200, remainingAmount: 160,
        status: "partial", payments: [{ amount: 40, notes: "First payment" }] }]);
      expect(budgetWorkspace(database, undefined, date)).toMatchObject({ spent: 0, utang: -40, onBudgetBalance: 360 });

      expect(() => repayAccountUtang(database, { accountId: "c", walletId: "a", date: "2025-03-24", amount: 1, notes: "" })).toThrow(/remaining balance/);
      expect(() => repayAccountUtang(database, { accountId: "c", walletId: "a", date, amount: 161, notes: "" })).toThrow(/remaining balance/);
      expect(db.select().from(transactions).all()).toHaveLength(4);

      const payment = repayAccountUtang(database, { accountId: "c", walletId: "a", date, amount: 100, notes: "Second payment" });
      expect(db.select().from(transactions).where(eq(transactions.id, payment)).get()).toMatchObject({ accountId: "a", amount: -100, kind: "transfer" });
      expect(db.select().from(transactions).where(eq(transactions.transferTransactionId, payment)).get()).toMatchObject({ accountId: "c", amount: 100 });
      saveLedgerEntry(database, { id: first, accountId: "a", transferAccountId: "c", date, amount: -45, notes: "Adjusted", status: "cleared" });
      expect(accountUtangLoans(database)[0]).toMatchObject({ remainingAmount: 55, status: "partial" });
      expect(budgetWorkspace(database, undefined, date)).toMatchObject({ spent: 0, utang: -145 });
      expect(db.select().from(utangPayments).all()).toEqual([]);
    } finally {
      sqlite.close();
    }
  });

  it("uses the root ledger balance for money lent and leaves the ledger intact when unlinked", () => {
    const database = fixture();
    const { db, sqlite } = database;
    try {
      const date = "2025-03-25";
      db.insert(transactions).values([
        { id: "advance", accountId: "c", date, amount: 100, isSplitParent: true },
        { id: "split-one", accountId: "c", date, amount: 60, parentTransactionId: "advance" },
        { id: "split-two", accountId: "c", date, amount: 40, parentTransactionId: "advance" },
      ]).run();
      saveUtangAccount(database, { accountId: "c", contactId: "person", direction: "lent" });
      expect(accountUtangLoans(database)[0]).toMatchObject({ principalAmount: 100, remainingAmount: 100, status: "open" });
      repayAccountUtang(database, { accountId: "c", walletId: "a", date, amount: 100, notes: "Settled" });
      expect(accountUtangLoans(database)[0]).toMatchObject({ remainingAmount: 0, status: "settled", payments: [{ amount: 100 }] });
      expect(ledgerAccounts(database).find(({ id }) => id === "a")?.balance).toBe(100);
      const entries = db.select().from(transactions).all();
      unlinkUtangAccount(database, "c");
      expect(accountUtangLoans(database)).toEqual([]);
      expect(db.select().from(transactions).all()).toEqual(entries);
    } finally {
      sqlite.close();
    }
  });
});

describe("repeating funding goals", () => {
  it("spreads a yearly bill over the cycles before its date, then starts over for next year", () => {
    const database = fixture();
    try {
      const today = "2026-12-15";
      saveCategoryRule(database, { categoryId: "food", rolloverMode: "carry_over", sweepTargetId: null, fundingGoalType: "target_by_date",
        fundingGoalAmount: 1200, fundingTargetDate: "2027-01-31", fundingRepeatMonths: 12, isFixedBill: false, dueDay: null }, today);
      const row = (month?: string) => budgetWorkspace(database, month, today).rows.find(({ categoryId }) => categoryId === "food")!;

      expect(row()).toMatchObject({ goalDate: "2027-01-31", suggestedFunding: 400 }); // three cycles until 2027-01-31
      expect(row("2027-01")).toMatchObject({ goalDate: "2027-01-31" }); // the cycle that contains the due date
      expect(row("2027-02")).toMatchObject({ goalDate: "2028-01-31", suggestedFunding: 100 }); // twelve cycles to next year

      expect(() => saveCategoryRule(database, { categoryId: "food", rolloverMode: "carry_over", sweepTargetId: null, fundingGoalType: "cap_max",
        fundingGoalAmount: 1200, fundingTargetDate: null, fundingRepeatMonths: 12, isFixedBill: false, dueDay: null }, today)).toThrow(/repeat/);
    } finally {
      database.sqlite.close();
    }
  });
});
