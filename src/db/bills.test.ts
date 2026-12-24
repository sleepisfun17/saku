import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it } from "vitest";
import { openBudgetDatabase, type BudgetDatabase } from ".";
import { billsWorkspace } from "./bills";
import { accountForecast, recordCashPlan, saveCashPlan } from "./cashForecast";
import { deleteLedgerEntry } from "./ledger";
import { resolveRecurringCash, saveRecurringCash } from "./recurrence";
import { accounts, payCycles, transactions } from "./schema";

const today = "2026-12-17";
let database: BudgetDatabase;
beforeEach(() => {
  database = openBudgetDatabase(":memory:");
  database.db.insert(accounts).values([{ id: "bank", name: "Bank", type: "checking" }, { id: "card", name: "Card", type: "credit_card" }]).run();
});
afterEach(() => { database.sqlite.close(); });

const repeat = (title: string, startDate: string, amount: number, options: Partial<Parameters<typeof saveRecurringCash>[1]> = {}) =>
  saveRecurringCash(database, { accountId: "bank", title, startDate, endDate: null, interval: "monthly", amount, categoryId: null, ...options });
const bills = (month: string) => billsWorkspace(database, today).bills.filter(({ dueDate }) => dueDate.startsWith(month))
  .map(({ title, status, amount }) => [title, status, amount]);

it("gathers payments from every account and leaves income out", () => {
  repeat("Rent", "2026-12-27", -800);
  repeat("Salary", "2026-12-25", 3000);
  repeat("Music", "2026-12-18", -10, { accountId: "card" });
  saveCashPlan(database, { accountId: "bank", title: "Dentist", dueDate: "2026-12-22", amount: -45, categoryId: null });
  saveCashPlan(database, { accountId: "bank", title: "Refund", dueDate: "2026-12-22", amount: 45, categoryId: null });
  expect(bills("2026-12")).toEqual([["Music", "open", 10], ["Dentist", "open", 45], ["Rent", "open", 800]]);
  expect(bills("2027-12")).toEqual([["Music", "open", 10], ["Rent", "open", 800]]);
});

it("shows what was really paid, and reopens a bill when its transaction is deleted", () => {
  const water = repeat("Water", "2026-12-10", -30);
  const gym = repeat("Gym", "2026-12-01", -70);
  const plan = saveCashPlan(database, { accountId: "bank", title: "Dentist", dueDate: "2026-12-12", amount: -45, categoryId: null });
  expect(bills("2026-12").map(([, status]) => status)).toEqual(["overdue", "overdue", "overdue"]);
  const paid = resolveRecurringCash(database, water, "2026-12-10", "2026-12-11", 33)!;
  resolveRecurringCash(database, gym, "2026-12-01");
  recordCashPlan(database, plan, "2026-12-12", 50);
  expect(bills("2026-12")).toEqual([["Gym", "skipped", 70], ["Water", "paid", 33], ["Dentist", "paid", 50]]);
  deleteLedgerEntry(database, paid);
  expect(bills("2026-12")[1]).toEqual(["Water", "overdue", 30]);
});

it("isn't overdue until the due window ends", () => {
  repeat("Power", "2026-12-15", -72, { windowDays: 2 });
  repeat("Gas", "2026-12-15", -20, { windowDays: 1 });
  expect(bills("2026-12")).toEqual([["Power", "open", 72], ["Gas", "overdue", 20]]);
});

it("looks a year ahead without saving pay cycles, and agrees with the forecast", () => {
  accountForecast(database, "bank", today);
  const cycles = () => database.db.select().from(payCycles).all().length;
  repeat("Allowance", "2026-12-20", -100, { interval: "payday" });
  const before = cycles();
  const ahead = billsWorkspace(database, today).bills.map(({ dueDate }) => dueDate);
  expect(cycles()).toBe(before);
  expect(ahead).toHaveLength(13);
  for (const date of ["2027-02-10", "2027-06-10", "2027-10-10"]) accountForecast(database, "bank", date);
  const forecast = accountForecast(database, "bank", "2027-11-10").forecast!.recurring.occurrences.map(({ dueDate }) => dueDate);
  expect(cycles()).toBeGreaterThan(before);
  expect(ahead.slice(0, forecast.length)).toEqual(forecast);
});

it("drops unpaid bills of a closed account and offers only its own transactions to link", () => {
  repeat("Rent", "2026-12-27", -800);
  repeat("Old card fee", "2026-12-20", -5, { accountId: "card" });
  database.db.insert(transactions).values([
    { id: "a", accountId: "bank", date: "2026-12-16", amount: -800 }, { id: "b", accountId: "card", date: "2026-12-16", amount: -5 },
  ]).run();
  expect(billsWorkspace(database, today).linkable).toMatchObject({ bank: [{ id: "a" }], card: [{ id: "b" }] });
  database.db.update(accounts).set({ closed: true }).where(eq(accounts.id, "card")).run();
  expect(bills("2026-12")).toEqual([["Rent", "open", 800]]);
});
