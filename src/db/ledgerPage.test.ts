import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultLedgerQuery, splitFilter, transfersFilter, uncategorizedFilter, type LedgerQuery } from "../domain/ledgerQuery";
import { statementBalance } from "../domain/ledgerBalance";
import { getMessages } from "../i18n";
import { openBudgetDatabase, type BudgetDatabase } from ".";
import { saveLedgerEntry } from "./ledger";
import { entriesToEdit, ledgerPage, reconcileEntries } from "./ledgerPage";
import { accounts, categories, categoryGroups, transactions } from "./schema";

const t = getMessages("en");
const today = "2026-12-24";
let database: BudgetDatabase;
const read = (query: Partial<LedgerQuery> = {}, messages = t) => ledgerPage(database, { ...defaultLedgerQuery, ...query }, { today, t: messages });
const notes = (query: Partial<LedgerQuery>) => {
  const { entries, rowIds } = read(query);
  return rowIds.map((id) => entries.find((entry) => entry.id === id)!.notes);
};
const add = (note: string, date: string, amount: number, more: Partial<Parameters<typeof saveLedgerEntry>[1]> = {}) =>
  saveLedgerEntry(database, { accountId: "bank", date, amount, notes: note, status: "uncleared", categoryId: null, ...more });

beforeEach(() => {
  database = openBudgetDatabase(":memory:");
  const { db } = database;
  db.insert(accounts).values([{ id: "bank", name: "Bank", type: "checking" }, { id: "cash", name: "Cash", type: "cash", sortOrder: 1 }]).run();
  db.insert(categoryGroups).values({ id: "daily", name: "Daily" }).run();
  db.insert(categories).values([{ id: "food", name: "Food", groupId: "daily" }, { id: "care", name: "Care", groupId: "daily" }]).run();
  add("pay", "2026-12-01", 5000, { payeeName: "ÉCOLE", status: "cleared" });
  add("groceries", "2026-12-10", -1234, { categoryId: "food" });
  add("mixed", "2026-12-11", -300, { splits: [{ amount: -100, categoryId: "care", notes: "" }, { amount: -200, categoryId: "food", notes: "" }] });
  add("move", "2026-12-12", -1000, { transferAccountId: "cash" });
  add("later", "2026-12-30", -50, { categoryId: "care" });
});
afterEach(() => { database.sqlite.close(); });

describe("the transactions page", () => {
  it("filters by account, status, payee and category, including the parts of a split", () => {
    expect(notes({ account: "bank" })).toEqual(["later", "move", "mixed", "groceries", "pay"]);
    expect(notes({ status: "cleared" })).toEqual(["pay"]);
    expect(notes({ payee: "école" })).toEqual(["pay"]);
    expect(notes({ payee: transfersFilter })).toEqual(["move", "move"]);
    expect(notes({ category: "food" })).toEqual(["mixed", "groceries"]);
    expect(notes({ category: splitFilter })).toEqual(["mixed"]);
    expect(notes({ category: uncategorizedFilter, account: "bank" })).toEqual(["move", "pay"]);
  });

  it("searches everything a row shows, in the language on screen", () => {
    expect(notes({ search: "école" })).toEqual(["pay"]);
    expect(notes({ search: "1,234" })).toEqual(["groceries"]);
    expect(notes({ search: "food, care" })).toEqual(["mixed"]);
    expect(notes({ search: "transfer · cash" })).toEqual(["move"]);
    expect(notes({ search: "2026-12-1" })).toEqual(["move", "move", "mixed", "groceries"]);
    expect(notes({ search: "100%" })).toEqual([]);
    const indonesian = getMessages("id");
    expect(read({ search: indonesian.ledger.transferPrefix }, indonesian).total).toBe(2);
  });

  it("sorts by amount and by name", () => {
    expect(notes({ account: "bank", sort: "payment" }).slice(0, 2)).toEqual(["groceries", "move"]);
    expect(notes({ account: "bank", sort: "deposit" })[0]).toBe("pay");
    expect(notes({ account: "bank", sort: "notes", descending: false })).toEqual(["groceries", "later", "mixed", "move", "pay"]);
  });

  it("includes split parts and the other side of a transfer, but not other pages", () => {
    for (let day = 1; day <= 28; day++) for (const half of ["a", "b"]) add(half, `2026-11-${String(day).padStart(2, "0")}`, -1);
    const first = read({ account: "bank" });
    expect(first).toMatchObject({ total: 61, page: 1 });
    expect(first.rowIds).toHaveLength(35);
    expect(first.entries).toHaveLength(35 + 2 + 1);
    const last = read({ account: "bank", page: 99 });
    expect(last.page).toBe(2);
    expect(last.rowIds).toHaveLength(26);
    expect(new Set([...first.rowIds, ...last.rowIds]).size).toBe(61);
  });

  it("keeps the running balance of the whole account while filtering", () => {
    const { running, rowIds } = read({ account: "bank", search: "mixed" });
    expect(running).toEqual({ byTransaction: { [rowIds[0]!]: 3466 }, todayBalance: 2466 });
    expect(read().running).toBeNull();
    expect(read({ account: "bank", search: "nothing" })).toMatchObject({ total: 0, page: 1, rowIds: [], running: { byTransaction: {}, todayBalance: 2466 } });
  });
});

it("gives reconciling the same balance as the full list", () => {
  const { db } = database;
  db.update(transactions).set({ status: "reconciled" }).run();
  add("coffee", "2026-12-13", -400, { status: "cleared" });
  add("again", "2026-12-10", -66);
  db.update(transactions).set({ status: "reconciled" }).run();
  add("new", "2026-12-14", -10, { status: "cleared" });
  const full = db.select().from(transactions).all().filter(({ accountId }) => accountId === "bank");
  const entries = reconcileEntries(database, "bank", t);
  expect(entries.filter(({ status }) => status !== "reconciled").map(({ label }) => label)).toEqual(["new"]);
  for (const date of ["2026-11-30", "2026-12-10", "2026-12-14", "2026-12-31"]) {
    const checked = new Set(entries.filter(({ status }) => status === "cleared").map(({ id }) => id));
    expect(statementBalance(entries, date, checked)).toBe(statementBalance(full, date, checked));
  }
});

it("gives a form the parts of a split and the other side of a transfer", () => {
  const all = database.db.select().from(transactions).all();
  const named = (note: string) => all.find(({ notes, accountId }) => notes === note && accountId === "bank")!.id;
  expect(entriesToEdit(database, [named("mixed")]).map(({ amount }) => amount).sort((a, b) => a - b)).toEqual([-300, -200, -100]);
  expect(entriesToEdit(database, [named("move")]).map(({ amount }) => amount)).toEqual([-1000, 1000]);
  expect(entriesToEdit(database, [])).toEqual([]);
});
