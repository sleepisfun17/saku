import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BudgetDatabase } from ".";

const context = vi.hoisted(() => ({ database: undefined as unknown }));
vi.mock("@/db", async (original) => ({ ...await original<typeof import("@/db")>(), budgetDatabase: () => context.database }));
vi.mock("@/i18n/server", () => ({ getServerLocale: async () => "en" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { NextRequest } from "next/server";
import { applyChange } from "@/app/actions";
import { GET } from "@/app/api/past-bills/route";
import { openBudgetDatabase } from ".";
import { exportBudgetBackup, restoreBudgetBackup } from "./backup";
import { billsWorkspace } from "./bills";
import { accountForecast } from "./cashForecast";
import { saveLedgerEntry } from "./ledger";
import { deleteRecurringCash, resolveRecurringCash, saveRecurringCash, scheduledOccurrences } from "./recurrence";
import { resetBudget } from "./resetBudget";
import { accounts, categories, categoryGroups, recurringCashEntries, recurringCashMonthAmounts, transactions } from "./schema";

let database: BudgetDatabase;
beforeEach(() => {
  database = openBudgetDatabase(":memory:");
  context.database = database;
  database.db.insert(accounts).values([{ id: "bank", name: "Bank", type: "checking" }, { id: "card", name: "Card", type: "credit_card" }]).run();
  database.db.insert(categoryGroups).values({ id: "home", name: "Home" }).run();
  database.db.insert(categories).values([{ id: "power", name: "Power", groupId: "home" }, { id: "food", name: "Food", groupId: "home" }]).run();
});
afterEach(() => { vi.useRealTimers(); database.sqlite.close(); });

const save = (options: Partial<Parameters<typeof saveRecurringCash>[1]> = {}) => saveRecurringCash(database, {
  accountId: "bank", title: "Power", startDate: "2026-11-20", endDate: null, interval: "monthly", amount: -100, categoryId: "power", ...options });
const amounts = (through: string) => scheduledOccurrences(database, "bank", through).occurrences.map(({ dueDate, amount }) => [dueDate, amount]);
const rows = () => database.db.select().from(recurringCashMonthAmounts).all().map(({ month, amount }) => [month, amount]);

it("expects each month's own amount in the forecast, the calendar and the ledger", () => {
  const id = save({ monthAmounts: { 12: -180, 1: -230 } });
  expect(amounts("2027-02-28")).toEqual([["2026-11-20", -100], ["2026-12-20", -180], ["2027-01-20", -230], ["2027-02-20", -100]]);
  expect(accountForecast(database, "bank", "2027-01-15").forecast!.events.map(({ amount }) => amount)).toContain(-230);
  resolveRecurringCash(database, id, "2026-12-20", "2026-12-21");
  resolveRecurringCash(database, id, "2027-01-20");
  expect(database.db.select().from(transactions).all()).toMatchObject([{ amount: -180 }]);
  const bills = billsWorkspace(database, "2027-01-22").bills.filter(({ dueDate }) => dueDate <= "2027-02-28");
  expect(bills.map(({ status, amount }) => [status, amount])).toEqual([["overdue", 100], ["paid", 180], ["skipped", 230], ["open", 100]]);
});

it("keeps the bill's own month when a business day rule moves it into the next one", () => {
  // 2027-01-31 is a Sunday, so January's bill is taken on 1 February.
  const id = save({ startDate: "2027-01-31", interval: "bimonthly", businessDayRule: "next_business_day", monthAmounts: { 1: -230, 3: -90 } });
  expect(amounts("2027-04-10")).toEqual([["2027-02-01", -230], ["2027-03-31", -90]]);
  resolveRecurringCash(database, id, "2027-02-01");
  expect(billsWorkspace(database, "2027-02-02").bills[0]).toMatchObject({ status: "skipped", amount: 230 });
});

it("replaces, limits and clears saved months, and deletes them with the schedule", () => {
  const id = save({ monthAmounts: { 1: -230, 2: -150 } });
  save({ id, monthAmounts: { 1: -240 } });
  expect(rows()).toEqual([[1, -240]]);
  save({ id, interval: "bimonthly", startDate: "2027-01-20", monthAmounts: { 1: -240, 2: -150 } });
  expect(rows()).toEqual([[1, -240]]);
  save({ id, interval: "payday", monthAmounts: { 1: -240 } });
  expect(rows()).toEqual([]);
  expect(() => save({ id, monthAmounts: { 1: 240 } })).toThrow(/amount/);
  expect(() => save({ id, monthAmounts: { 1: 0 } })).toThrow(/amount/);
  save({ id, monthAmounts: { 1: -240 } });
  deleteRecurringCash(database, id);
  expect(rows()).toEqual([]);
});

it("saves the form's months, with sums and blanks, only while the option is on", async () => {
  const send = (fields: Record<string, string>) => {
    const form = new FormData();
    for (const [key, value] of Object.entries({ operation: "recurring-cash", accountId: "bank", title: "Power", kind: "payment",
      startDate: "2027-01-20", interval: "monthly", amount: "15,000", categoryId: "power", ...fields })) form.set(key, value);
    return applyChange({}, form);
  };
  expect(await send({ byMonth: "on", monthAmount1: "20000+3,000", monthAmount2: "", monthAmount12: "18000" })).toEqual({ success: true });
  expect(rows()).toEqual([[1, -23000], [12, -18000]]);
  const { id } = database.db.select().from(recurringCashEntries).get()!;
  expect((await send({ id, byMonth: "on", monthAmount1: "-5" })).error).toBeTruthy();
  expect(rows()).toHaveLength(2);
  expect(await send({ id, monthAmount1: "23000" })).toEqual({ success: true });
  expect(rows()).toEqual([]);
});

it("reads past bills for one category, split parts included", async () => {
  vi.useFakeTimers({ now: new Date("2026-12-24T03:00:00Z"), toFake: ["Date"] });
  const spend = (date: string, amount: number, options: Partial<Parameters<typeof saveLedgerEntry>[1]> = {}) =>
    saveLedgerEntry(database, { accountId: "bank", date, amount, payeeName: "Shop", categoryId: "power", notes: "", status: "cleared", ...options });
  spend("2026-01-22", -15010);
  spend("2026-11-24", -900, { accountId: "card", splits: [{ amount: -700, categoryId: "power", notes: "" }, { amount: -200, categoryId: "food", notes: "" }] });
  spend("2026-11-24", -50, { categoryId: "food" });
  const read = (query: string) => GET(new NextRequest(`http://localhost/api/past-bills?${query}`));
  const response = await read("category=power&kind=payment&start=2027-01-20&interval=monthly&window=5");
  expect(await response.json()).toEqual({ bills: [{ month: "2026-01", amount: 15010 }, { month: "2026-11", amount: 700 }] });
  expect((await read("category=power&start=2027-01-20&interval=weekly")).status).toBe(400);
  expect((await read("category=power&start=soon&interval=monthly")).status).toBe(400);
});

it("keeps months in a backup, and restores one made before they existed", () => {
  const id = save({ monthAmounts: { 1: -230 } });
  const current = exportBudgetBackup(database);
  const older = JSON.parse(current);
  delete older.tables.recurring_cash_month_amounts;
  older.schema -= 1;
  save({ id });
  restoreBudgetBackup(database, current);
  expect(rows()).toEqual([[1, -230]]);
  restoreBudgetBackup(database, JSON.stringify(older));
  expect(rows()).toEqual([]);
  expect(amounts("2026-11-30")).toEqual([["2026-11-20", -100]]);
});

it("is cleared when the budget is reset", () => {
  save({ monthAmounts: { 1: -230 } });
  const folder = mkdtempSync(path.join(tmpdir(), "saku-reset-"));
  vi.stubEnv("SAKU_BACKUP_DIR", folder);
  try {
    resetBudget(database, "keep_setup");
    expect(rows()).toEqual([]);
  } finally {
    vi.unstubAllEnvs();
    rmSync(folder, { recursive: true, force: true });
  }
});
