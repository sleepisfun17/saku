import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const page = vi.hoisted(() => {
  // Set before the database module can open the real budget.
  process.env.SAKU_DB_PATH = ":memory:";
  return { locale: "en", revalidatePath: vi.fn() };
});
vi.mock("next/cache", () => ({ revalidatePath: page.revalidatePath }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: page.locale }) }) }));

import { budgetDatabase, readSettings } from "@/db";
import { accounts, categories, categoryGroups, contacts, recurringCashEntries, transactions, utangPayments, utangRecords } from "@/db/schema";
import { applyChange } from "./actions";

const { db, sqlite } = budgetDatabase();
const save = (operation: string, fields: Record<string, string> = {}) => {
  const form = new FormData();
  for (const [key, value] of Object.entries({ operation, ...fields })) form.set(key, value);
  return applyChange({}, form);
};
const succeed = async (operation: string, fields?: Record<string, string>) => expect(await save(operation, fields)).toMatchObject({ success: true });
const only = <T>(rows: T[]) => { expect(rows).toHaveLength(1); return rows[0]; };

beforeEach(() => {
  expect(sqlite.memory).toBe(true);
  page.locale = "en";
  page.revalidatePath.mockClear();
  for (const table of [utangPayments, utangRecords, recurringCashEntries, transactions, contacts, categories, categoryGroups, accounts]) db.delete(table).run();
  db.insert(accounts).values({ id: "bank", name: "Bank", type: "checking" }).run();
});

describe("saving forms", () => {
  it("has a handler for every form, and a form for every handler", () => {
    const actions = readFileSync(join(import.meta.dirname, "actions.ts"), "utf8");
    const handled = new Set([...actions.matchAll(/case "([\w-]+)":/g)].map(([, name]) => name));
    const root = join(import.meta.dirname, "..");
    const source = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".tsx"))
      .map((file) => readFileSync(join(root, file), "utf8")).join("\n");
    const used = new Set([...source.matchAll(/operation="([\w-]+)"/g)].map(([, name]) => name));
    expect(used.size).toBeGreaterThan(20);
    expect([...used].filter((name) => !handled.has(name))).toEqual([]);
    expect([...handled].filter((name) => !source.includes(`"${name}"`))).toEqual([]);
  });

  it("creates, edits, repays, and deletes a loan", async () => {
    const loan = { contactId: "new", contactName: "Ana", title: "Laptop", amount: "1000", date: "2026-11-01", accountId: "bank" };
    await succeed("loan", { ...loan, direction: "lent" });
    const { id, principalAmount } = only(db.select().from(utangRecords).all());
    await succeed("loan-update", { ...loan, id, contactName: "ana", amount: "2000" });
    expect(only(db.select().from(utangRecords).all())).toMatchObject({ direction: "lent", principalAmount: principalAmount * 2 });
    only(db.select().from(contacts).all());
    await succeed("repay", { recordId: id, id, amount: "500", date: "2026-11-02", accountId: "bank" });
    const payment = only(db.select().from(utangPayments).all());
    await succeed("repay-update", { id: payment.id, amount: "2000", date: "2026-11-02", accountId: "bank" });
    expect(only(db.select().from(utangRecords).all()).status).toBe("settled");
    await succeed("repay-delete", { id: payment.id });
    await succeed("loan-delete", { id });
    expect(db.select().from(transactions).all()).toEqual([]);
  });

  it("edits, closes, reopens, and deletes an account", async () => {
    await succeed("account-update", { id: "bank", name: "Main", type: "savings", scope: "off" });
    expect(only(db.select().from(accounts).all())).toMatchObject({ name: "Main", type: "savings", onBudget: false });
    await succeed("account-update", { id: "bank", name: "Main", type: "savings" });
    expect(only(db.select().from(accounts).all()).onBudget).toBe(false);
    await succeed("account-close", { id: "bank" });
    expect(only(db.select().from(accounts).all()).closed).toBe(true);
    await succeed("account-reopen", { id: "bank" });
    await succeed("account-delete", { id: "bank" });
    expect(db.select().from(accounts).all()).toEqual([]);
  });

  it("adds a recurring schedule and deletes it", async () => {
    await succeed("recurring-cash", { accountId: "bank", title: "Rent", startDate: "2026-12-01", amount: "500", kind: "payment",
      interval: "monthly", windowDays: "0", businessDayRule: "exact" });
    await succeed("recurring-delete", { id: only(db.select().from(recurringCashEntries).all()).id });
    expect(db.select().from(recurringCashEntries).all()).toEqual([]);
  });

  it("refreshes pages only after a successful save", async () => {
    await succeed("setup-show");
    expect(page.revalidatePath).toHaveBeenCalledWith("/", "layout");
    page.revalidatePath.mockClear();
    expect((await save("account-update", { id: "bank", name: "", type: "savings" })).error).toBeTruthy();
    expect(page.revalidatePath).not.toHaveBeenCalled();
  });

  it("explains problems in the chosen language and rolls back", async () => {
    const loan = { contactId: "new", contactName: "Ana", title: "Laptop", direction: "lent", amount: "0", date: "2026-11-01" };
    const english = await save("loan", loan);
    page.locale = "id";
    const indonesian = await save("loan", loan);
    expect(english.error).toBeTruthy();
    expect(indonesian.error).toBeTruthy();
    expect(indonesian.error).not.toBe(english.error);
    // The contact is created in the same save, so it must not survive the failure.
    expect(db.select().from(contacts).all()).toEqual([]);
    expect((await save("no-such-operation")).error).toBeTruthy();
    expect(readSettings(budgetDatabase()).id).toBe(1);
  });
});
