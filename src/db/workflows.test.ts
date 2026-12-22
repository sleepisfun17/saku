import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { openBudgetDatabase, readSettings, type BudgetDatabase } from ".";
import { cycleForMonth, localDate, shiftMonth } from "../domain/cycleEngine";
import { readBankStatement } from "../domain/bankStatement";
import { applyBudgetShortcut, budgetWorkspace, setAllocation } from "./budget";
import { commitStatement, previewStatement } from "./bankStatement";
import { accountForecast, recordCashPlan, saveCashPlan } from "./cashForecast";
import { deleteLedgerEntry, saveLedgerEntry } from "./ledger";
import { exportBudgetBackup, previewBudgetBackup, restoreBudgetBackup } from "./backup";
import { resolveRecurringCash, saveRecurringCash, toggleRecurringCash } from "./recurrence";
import { accounts, categories, categoryGroups, categoryRules, payees, transactions } from "./schema";
import { saveSettings } from "./settings";

function testDatabase(run: (database: BudgetDatabase) => void) {
  const database = openBudgetDatabase(":memory:");
  try {
    database.db.insert(accounts).values({ id: "bank", name: "Bank", type: "checking" }).run();
    run(database);
  } finally { database.sqlite.close(); }
}

describe("pay-cycle workflows", () => {
  it("combines public holidays with custom closures when rebuilding cycles", () => testDatabase((database) => {
    const today = "2026-11-27";
    const prior = budgetWorkspace(database, "2026-12", today).cycle;
    const settings = { ...readSettings(database), paydayDay: 25, holidayCountry: "JP" as const,
      holidayRule: "next_business_day" as const, publicHolidays: ["2026-12-25"], holidays: ["2026-12-28"] };
    saveSettings(database, settings, today, "all");
    expect(budgetWorkspace(database, "2026-12", today).cycle).toMatchObject({ id: prior.id, startDate: "2026-12-29" });
    expect(readSettings(database)).toMatchObject({ holidayCountry: "JP", publicHolidays: ["2026-12-25"], holidays: ["2026-12-28"], currencySymbol: "¥" });
    saveSettings(database, { ...settings, holidayCountry: "manual", currencySymbol: "Rp" }, today, "all");
    expect(budgetWorkspace(database, "2026-12", today).cycle).toMatchObject({ id: prior.id, startDate: "2026-12-25" });
    expect(readSettings(database)).toMatchObject({ holidayCountry: "manual", publicHolidays: [], holidays: ["2026-12-28"], currencySymbol: "Rp" });
  }));

  it("restores an earlier Saku backup with manual holidays intact", () => testDatabase((database) => {
    const today = "2026-11-27";
    saveSettings(database, { ...readSettings(database), holidays: ["2026-12-25"], currencySymbol: "Rp" }, today, "all");
    const legacy = JSON.parse(exportBudgetBackup(database));
    delete legacy.tables.cycle_settings[0].holiday_country;
    delete legacy.tables.cycle_settings[0].public_holidays;
    saveSettings(database, { ...readSettings(database), holidayCountry: "JP", publicHolidays: ["2026-11-03"], currencySymbol: "¥" }, today, "all");
    const backup = JSON.stringify(legacy);
    expect(previewBudgetBackup(database, backup).accounts).toBe(1);
    restoreBudgetBackup(database, backup);
    expect(readSettings(database)).toMatchObject({ holidayCountry: "manual", publicHolidays: [], holidays: ["2026-12-25"], currencySymbol: "Rp" });
  }));

  it("walks past adjacent holidays and weekends and preserves cycle IDs when rebasing", () => testDatabase((database) => {
    const settings = { ...readSettings(database), paydayDay: 25, holidayRule: "next_business_day" as const,
      holidays: ["2026-12-25", "2026-12-28"] };
    expect(cycleForMonth("2026-11", settings).endDate).toBe("2026-12-28");
    expect(cycleForMonth("2026-12", settings).startDate).toBe("2026-12-29");
    expect(cycleForMonth("2026-12", { ...settings, holidayRule: "previous_business_day" }).startDate).toBe("2026-12-24");
    const prior = budgetWorkspace(database, "2026-12", "2026-11-27").cycle;
    saveSettings(database, settings, "2026-11-27", "all");
    expect(budgetWorkspace(database, "2026-12", "2026-11-27").cycle).toMatchObject({ id: prior.id, startDate: "2026-12-29" });
  }));

  it("forecasts month-end and shifted payday schedules and resolves occurrences once", () => testDatabase((database) => {
    saveSettings(database, { ...readSettings(database), paydayDay: 25, holidayRule: "previous_business_day", holidays: ["2026-12-25"] }, "2026-12-28", "all");
    const common = { accountId: "bank", categoryId: null, endDate: null };
    const bill = saveRecurringCash(database, { ...common, title: "Rent", interval: "monthly", startDate: "2026-12-31", amount: -1000 });
    const salary = saveRecurringCash(database, { ...common, title: "Salary", interval: "payday", startDate: "2026-12-01", amount: 2000 });
    const read = (today: string) => accountForecast(database, "bank", today).forecast!;
    expect(read("2026-12-28").events.map(({ date, amount }) => [date, amount])).toEqual([["2026-12-28", 2000], ["2026-12-31", -1000]]);
    expect(read("2026-12-28").balance).toBe(0);
    expect(resolveRecurringCash(database, salary, "2026-12-24", "2026-12-28")).toBeTruthy();
    resolveRecurringCash(database, salary, "2026-12-24", "2026-12-28");
    expect(read("2026-12-28").balance).toBe(2000);
    resolveRecurringCash(database, bill, "2026-12-31");
    expect(read("2026-12-28").events).toEqual([]);
    expect(read("2027-02-24").recurring.occurrences).toContainEqual(expect.objectContaining({ scheduleId: bill, dueDate: "2027-01-31" }));
    expect(read("2027-02-25").recurring.occurrences).toContainEqual(expect.objectContaining({ scheduleId: bill, dueDate: "2027-02-28" }));
    toggleRecurringCash(database, bill, false);
    expect(read("2027-02-25").recurring.occurrences.some(({ scheduleId }) => scheduleId === bill)).toBe(false);
  }));

  it("previews exact matches, leaves ambiguous rows for review, and imports each statement row once", () => testDatabase((database) => {
    const { db } = database;
    db.insert(payees).values({ id: "market", name: "Market, Inc." }).run();
    db.insert(transactions).values([
      { id: "exact", accountId: "bank", date: "2026-11-24", amount: -550, payeeId: "market", notes: "Preserve my note" },
      { id: "other", accountId: "bank", date: "2026-11-25", amount: -550, notes: "Another merchant" },
    ]).run();
    const source = 'Date,Amount,Payee,ID\r\n2026-11-24,-550.00,"Market, Inc.",tx1\r\n2026-11-25,-550,New merchant,tx2\r\n2026-11-26,1000,Salary,tx3';
    const preview = previewStatement(database, "bank", source);
    expect(preview.rows.map(({ suggested }) => suggested)).toEqual(["exact", "skip", "new"]);
    expect(commitStatement(database, "bank", source, preview.token, {})).toEqual({ added: 1, matched: 1, skipped: 1 });
    expect(db.select().from(transactions).where(eq(transactions.id, "exact")).get()).toMatchObject({ status: "cleared", notes: "Preserve my note" });
    expect(() => commitStatement(database, "bank", source, preview.token, {})).toThrow(/Preview/);
    const next = previewStatement(database, "bank", source);
    expect(next.rows.map(({ suggested }) => suggested)).toEqual(["imported", "skip", "imported"]);
    expect(commitStatement(database, "bank", source, next.token, { [next.rows[1].key]: "other" })).toEqual({ added: 0, matched: 1, skipped: 2 });
    expect(readBankStatement("<OFX><BANKTRANLIST><STMTTRN><DTPOSTED>20261127<TRNAMT>-.50<NAME>A &amp; B<FITID>42</STMTTRN></BANKTRANLIST></OFX>", 2, "$"))
      .toEqual([{ date: "2026-11-27", amount: -50, payee: "A & B", memo: "", sourceId: "42" }]);
  }));

  it("caps goal funding at remaining funds and copies a previous cycle without overwriting existing assignments", () => testDatabase((database) => {
    const { db } = database;
    db.insert(categoryGroups).values({ id: "group", name: "Essentials" }).run();
    db.insert(categories).values([{ id: "rent", groupId: "group", name: "Rent" },
      { id: "saving", groupId: "group", name: "Saving", sortOrder: 1 }]).run();
    db.insert(categoryRules).values({ categoryId: "rent", fundingGoalType: "fixed_per_cycle", fundingGoalAmount: 800 }).run();
    const today = localDate(readSettings(database).timeZone);
    const current = budgetWorkspace(database).cycle;
    const prior = budgetWorkspace(database, shiftMonth(current.nominalMonth, -1)).cycle;
    db.insert(transactions).values({ id: "opening", accountId: "bank", date: today, amount: 500, kind: "opening_balance" }).run();
    applyBudgetShortcut(database, current.id, "fund_goals");
    expect(budgetWorkspace(database)).toMatchObject({ available: 0, budgeted: 500 });
    setAllocation(database, prior.id, "rent", 100);
    setAllocation(database, prior.id, "saving", 100);
    applyBudgetShortcut(database, current.id, "copy_previous");
    expect(budgetWorkspace(database).rows.map(({ budgeted }) => budgeted)).toEqual([500, 100]);
  }));

  it("restores a full backup with cross-linked entries and rolls back an invalid restore", () => testDatabase((database) => {
    const { db } = database;
    db.insert(accounts).values({ id: "wallet", name: "Wallet", type: "cash" }).run();
    db.insert(transactions).values([
      { id: "out", accountId: "bank", date: "2026-11-24", amount: -500, kind: "transfer" },
      { id: "in", accountId: "wallet", date: "2026-11-24", amount: 500, kind: "transfer", transferTransactionId: "out" },
    ]).run();
    db.update(transactions).set({ transferTransactionId: "in" }).where(eq(transactions.id, "out")).run();
    const backup = exportBudgetBackup(database);
    db.update(accounts).set({ name: "Changed" }).where(eq(accounts.id, "bank")).run();
    const broken = JSON.parse(backup);
    broken.tables.transactions[0].account_id = "missing";
    expect(() => restoreBudgetBackup(database, JSON.stringify(broken))).toThrow(/broken/);
    expect(db.select().from(accounts).where(eq(accounts.id, "bank")).get()?.name).toBe("Changed");
    restoreBudgetBackup(database, backup);
    expect(JSON.parse(exportBudgetBackup(database))).toEqual(JSON.parse(backup));
  }));

  it("reserves variable-date bill windows conservatively and records actual amounts", () => testDatabase((database) => {
    const { db } = database;
    db.insert(transactions).values({ id: "open", accountId: "bank", date: "2026-12-01", amount: 10000, kind: "opening_balance" }).run();
    const hikari = saveRecurringCash(database, {
      accountId: "bank", title: "Rakuten Hikari", interval: "monthly",
      startDate: "2026-12-04", endDate: null, windowDays: 5, amount: -5280, categoryId: null,
    });
    const oneOff = saveCashPlan(database, {
      accountId: "bank", title: "Phone", dueDate: "2026-12-10", dueDateEnd: "2026-12-12", amount: -2000, categoryId: null,
    });

    const midWindow = accountForecast(database, "bank", "2026-12-06").forecast!;
    expect(midWindow.recurring.occurrences[0]).toMatchObject({ dueDate: "2026-12-04", dueDateEnd: "2026-12-09" });
    expect(midWindow.plans[0]).toMatchObject({ dueDate: "2026-12-10", dueDateEnd: "2026-12-12" });
    // Both bills are reserved from earliest date through the window
    expect(midWindow.events).toEqual([
      { id: `plan:${oneOff}`, label: "Phone", date: "2026-12-10", amount: -2000 },
      { id: `recurring:${hikari}:2026-12-04`, label: "Rakuten Hikari", date: "2026-12-06", amount: -5280 },
    ]);

    resolveRecurringCash(database, hikari, "2026-12-04", "2026-12-07", 5400);
    recordCashPlan(database, oneOff, "2026-12-11", 1800);
    const after = accountForecast(database, "bank", "2026-12-11").forecast!;
    expect(after.balance).toBe(10000 - 5400 - 1800);
    expect(after.events).toEqual([]);
  }));

  it("shifts monthly recurring bills by business-day rules and links existing transactions", () => testDatabase((database) => {
    const { db } = database;
    saveSettings(database, { ...readSettings(database), holidays: ["2026-11-09"] }, "2026-11-01", "all");
    // 2026-11-07 is Saturday; 2026-11-08 is Sunday; 2026-11-09 is a holiday -> next business day is 2026-11-10
    const bill = saveRecurringCash(database, {
      accountId: "bank", title: "Bank Bill", interval: "monthly",
      startDate: "2026-11-07", endDate: null, windowDays: 0, businessDayRule: "next_business_day", amount: -3000, categoryId: null,
    });
    const oneOff = saveCashPlan(database, {
      accountId: "bank", title: "Internet", dueDate: "2026-11-12", amount: -4000, categoryId: null,
    });

    const before = accountForecast(database, "bank", "2026-11-05").forecast!;
    expect(before.recurring.occurrences[0]?.dueDate).toBe("2026-11-10");

    // User already entered these transactions in the ledger
    const tx1 = saveLedgerEntry(database, { accountId: "bank", date: "2026-11-10", amount: -3000, payeeName: "Bank Bill", notes: "", status: "cleared" });
    const tx2 = saveLedgerEntry(database, { accountId: "bank", date: "2026-11-12", amount: -4000, payeeName: "Internet", notes: "", status: "cleared" });

    expect(before.linkableTransactions.map((t) => t.id)).toEqual([]);
    const withEntries = accountForecast(database, "bank", "2026-11-05").forecast!;
    expect(withEntries.linkableTransactions.map((t) => t.id).sort()).toEqual([tx1, tx2].sort());

    resolveRecurringCash(database, bill, "2026-11-10", undefined, undefined, tx1);
    recordCashPlan(database, oneOff, "", undefined, tx2);

    const linked = accountForecast(database, "bank", "2026-11-05").forecast!;
    expect(linked.recurring.occurrences.map((o) => o.dueDate)).toEqual(["2026-12-07"]);
    expect(linked.plans).toEqual([]);
    expect(db.select().from(transactions).all()).toHaveLength(2);

    // Deleting a linked transaction returns the scheduled item back to pending
    deleteLedgerEntry(database, tx2);
    const afterDelete = accountForecast(database, "bank", "2026-11-05").forecast!;
    expect(afterDelete.plans).toHaveLength(1);
    expect(afterDelete.plans[0]?.id).toBe(oneOff);
  }));
});
