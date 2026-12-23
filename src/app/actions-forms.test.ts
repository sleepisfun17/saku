import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BudgetDatabase } from "@/db";

const context = vi.hoisted(() => ({ database: undefined as unknown, locale: "en" }));
vi.mock("@/db", async (original) => ({ ...await original<typeof import("@/db")>(), budgetDatabase: () => context.database }));
vi.mock("@/i18n/server", () => ({ getServerLocale: async () => context.locale }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { openBudgetDatabase } from "@/db";
import { accounts, budgetAllocations, categories, categoryGroups, categoryRuleHistory, categoryRules, payCycles, transactions } from "@/db/schema";
import { applyChange } from "./actions";

let database: BudgetDatabase;
const send = (operation: string, fields: Record<string, string> = {}) => {
  const form = new FormData();
  for (const [key, value] of Object.entries({ operation, ...fields })) form.set(key, value);
  return applyChange({}, form);
};

beforeEach(() => {
  database = openBudgetDatabase(":memory:");
  context.database = database;
  context.locale = "en";
  database.db.insert(accounts).values([{ id: "bank", name: "Bank", type: "checking" }, { id: "cash", name: "Cash", type: "cash" }]).run();
  database.db.insert(categoryGroups).values({ id: "living", name: "Living" }).run();
  database.db.insert(categories).values({ id: "food", name: "Food", groupId: "living" }).run();
});
afterEach(() => database.sqlite.close());

describe("category window", () => {
  const defaults = { id: "food", groupId: "living", rolloverMode: "carry_over", fundingGoalType: "none" };
  const name = () => database.db.select().from(categories).get()!.name;

  it("saves the name and the rules together", async () => {
    expect(await send("category-update", { ...defaults, name: "Groceries", rolloverMode: "reset_zero", fundingGoalType: "cap_max", fundingGoalAmount: "1,000 * 3" }))
      .toEqual({ success: true });
    expect(name()).toBe("Groceries");
    expect(database.db.select().from(categoryRules).get()).toMatchObject({ rolloverMode: "reset_zero", fundingGoalAmount: 3000 });
  });

  it("saves nothing when the rules have a mistake", async () => {
    expect((await send("category-update", { ...defaults, name: "Groceries", rolloverMode: "sweep_to_category" })).error).toBeTruthy();
    expect(name()).toBe("Food");
  });

  it("keeps a category deletable when only its name changed", async () => {
    await send("category-update", { ...defaults, name: "Groceries" });
    expect(database.db.select().from(categoryRuleHistory).all()).toEqual([]);
    expect(await send("category-delete", { id: "food" })).toEqual({ success: true });
  });
});

describe("amounts", () => {
  const entry = { accountId: "bank", date: "2026-12-01", status: "uncleared" };

  it("adds up a sum typed into an envelope", async () => {
    database.db.insert(payCycles).values({ id: 1, nominalMonth: "2026-12", startDate: "2026-12-01", endDate: "2026-12-31" }).run();
    expect(await send("allocate", { cycleId: "1", categoryId: "food", amount: "50000+20,000" })).toEqual({ success: true });
    expect(database.db.select().from(budgetAllocations).get()).toMatchObject({ amount: 70_000 });
  });

  it("refuses a new transaction of zero but still edits an imported one", async () => {
    expect(await send("ledger", { ...entry, amount: "0" })).toEqual({ error: "Enter an amount other than zero." });
    database.db.insert(transactions).values({ id: "old", accountId: "bank", date: "2026-12-01", amount: 0 }).run();
    expect(await send("ledger", { ...entry, id: "old", amount: "0", notes: "Checked" })).toEqual({ success: true });
    expect(database.db.select().from(transactions).all()).toMatchObject([{ id: "old", notes: "Checked" }]);
  });
});

describe("account names", () => {
  const account = { type: "cash", scope: "on" };

  it("refuses a name that another account uses", async () => {
    const taken = { error: "Another account already uses that name." };
    expect(await send("account", { ...account, name: " bank " })).toEqual(taken);
    expect(await send("account-update", { ...account, id: "cash", name: "BANK" })).toEqual(taken);
    expect(await send("account-update", { ...account, id: "bank", name: "BANK" })).toEqual({ success: true });
  });

  it("still edits imported accounts that share a name", async () => {
    database.db.update(accounts).set({ name: "Bank" }).where(eq(accounts.id, "cash")).run();
    expect(await send("account-update", { ...account, id: "cash", name: "Bank" })).toEqual({ success: true });
  });
});

it("explains a wrong time zone in the chosen language", async () => {
  context.locale = "id";
  expect(await send("settings", { paydayDay: "25", weekendRule: "exact", currencySymbol: "Rp", currencyDecimals: "0", timeZone: "Jakarta" }))
    .toEqual({ error: "Masukkan zona waktu yang valid, misalnya Asia/Jakarta." });
});
