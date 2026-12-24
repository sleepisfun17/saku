import { afterEach, beforeEach, expect, it } from "vitest";
import { openBudgetDatabase, type BudgetDatabase } from ".";
import { billSavings } from "./billSaving";
import { budgetWorkspace, setAllocation } from "./budget";
import { saveLedgerEntry } from "./ledger";
import { resolveRecurringCash, saveRecurringCash, toggleRecurringCash } from "./recurrence";
import { accounts, categories, categoryGroups, categoryRules, cycleSettings, payCycles } from "./schema";

const today = "2026-12-12";
let database: BudgetDatabase;
beforeEach(() => {
  database = openBudgetDatabase(":memory:");
  const { db } = database;
  db.update(cycleSettings).set({ paydayDay: 10, weekendRule: "exact" }).run();
  db.insert(accounts).values([{ id: "bank", name: "Bank", type: "checking" }, { id: "away", name: "Away", type: "savings", onBudget: false }]).run();
  db.insert(categoryGroups).values({ id: "home", name: "Home" }).run();
  db.insert(categories).values(["power", "rent", "prime"].map((id) => ({ id, name: id, groupId: "home" }))).run();
});
afterEach(() => { database.sqlite.close(); });

const save = (options: Partial<Parameters<typeof saveRecurringCash>[1]> = {}) => saveRecurringCash(database, {
  accountId: "bank", title: "Power", startDate: "2026-12-20", endDate: null, interval: "monthly", amount: -1000, categoryId: "power", ...options });
const savings = () => {
  const { cycle, rows } = budgetWorkspace(database, undefined, today);
  return billSavings(database, cycle, rows);
};
const winter = { monthAmounts: { 12: -3000, 1: -4000 } }; // 17,000 a year

it("gives a steady amount and what winter still needs, and follows the envelope", () => {
  const id = save(winter);
  // Rounded up from 1,417. December and January come to 7,000, but only one payday follows before January's bill.
  expect(savings().get("power")).toEqual({ each: 1420, now: 1420,
    first: { amount: 1580, date: "2026-12-20" }, most: { amount: 4160, date: "2027-01-20" } });
  const { cycle } = budgetWorkspace(database, undefined, today);
  setAllocation(database, cycle.id, "power", 5580);
  expect(savings().get("power")).toEqual({ each: 1420, now: 0, first: null, most: null });
  resolveRecurringCash(database, id, "2026-12-20", today);
  expect(savings().get("power")).toMatchObject({ now: 0, first: null });
  saveLedgerEntry(database, { accountId: "bank", date: today, amount: -500, payeeName: "Heater", categoryId: "power", notes: "", status: "cleared" });
  expect(savings().get("power")).toMatchObject({ now: 0, first: { amount: 500, date: "2027-01-20" }, most: null });
});

it("covers all twelve paydays ahead without saving new pay cycles", () => {
  save(winter);
  const { cycle, rows } = budgetWorkspace(database, undefined, today);
  const count = () => database.db.select().from(payCycles).all().length;
  const before = count();
  const { each, now, first, most } = billSavings(database, cycle, rows).get("power")!;
  expect(count()).toBe(before);
  // Twelve bills, from December to November, against this payday and the eleven after it.
  expect(now + (most ?? first)!.amount + 11 * each).toBeGreaterThanOrEqual(17_000);
});

it("adds up every bill in the category, yearly ones too", () => {
  save({ startDate: "2027-06-05", interval: "yearly", amount: -5900, categoryId: "prime" });
  save({ startDate: "2026-12-15", amount: -100, categoryId: "prime" });
  // Only six paydays come before June, so half of the yearly bill is still missing.
  expect(savings().get("prime")).toEqual({ each: 592, now: 592, first: { amount: 2948, date: "2027-06-05" }, most: null });
});

it("stays quiet for steady bills, income, paused or off-budget schedules, own goals, and envelopes that empty themselves", () => {
  save({ categoryId: "rent" });
  save({ accountId: "away", ...winter });
  toggleRecurringCash(database, save(winter), false);
  save({ amount: 1000, monthAmounts: { 1: 4000 } });
  save({ ...winter, endDate: "2026-12-05", startDate: "2026-01-20" });
  expect(savings().size).toBe(0);
  toggleRecurringCash(database, save(winter), true);
  expect(savings().has("power")).toBe(true);
  database.db.insert(categoryRules).values({ categoryId: "power", rolloverMode: "reset_zero" }).run();
  expect(savings().size).toBe(0);
  database.db.update(categoryRules).set({ rolloverMode: "carry_over", fundingGoalType: "cap_max", fundingGoalAmount: 1 }).run();
  expect(savings().size).toBe(0);
});
