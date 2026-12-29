import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cache = vi.hoisted(() => {
  // Set before the database module can open the real budget.
  process.env.SAKU_DB_PATH = ":memory:";
  return { revalidatePath: vi.fn() };
});
vi.mock("next/cache", () => cache);

import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { budgetDatabase } from "@/db";
import { saveLedgerEntry } from "@/db/ledger";
import { previewActualRemoval, removeActualImport } from "@/db/removeActualImport";
import { accountReconciliations, accounts, categories, categoryGroups, payees, transactions } from "@/db/schema";
import { GET as getSimilar } from "../similar/route";
import { GET } from "./metadata/route";
import { POST } from "./receipts/route";

const database = budgetDatabase();
const { db, sqlite } = database;
const token = "test-token";
const bearer = { authorization: `Bearer ${token}` };
const metadata = (headers: Record<string, string> = bearer) => GET(new Request("http://127.0.0.1:3211/api/bridge/metadata", { headers }));
const post = (body: unknown, headers: Record<string, string> = bearer) => POST(new Request("http://127.0.0.1:3211/api/bridge/receipts",
  { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) }));
const receipt = { externalId: "pantry-pulse:receipt:42", date: "2026-12-27", accountId: "paypay", payeeName: "", amount: -3480,
  notes: "Cook Mart - 若鶏ムネ肉", status: "uncleared", categoryId: "groceries" };
const splits = [{ amount: -2980, categoryId: "groceries", notes: "Groceries (6 items)" }, { amount: -500, categoryId: "household", notes: "Household (1 item)" }];
const rows = () => db.select().from(transactions).all();

beforeEach(() => {
  expect(sqlite.memory).toBe(true);
  vi.stubEnv("SAKU_BRIDGE_TOKEN", token);
  cache.revalidatePath.mockClear();
  for (const table of [transactions, accountReconciliations, payees, categories, categoryGroups, accounts]) db.delete(table).run();
  db.insert(accounts).values([
    { id: "bank", name: "Bank", type: "checking", onBudget: false, sortOrder: 2 },
    { id: "paypay", name: "PayPay", type: "e_wallet", sortOrder: 1 },
    { id: "old", name: "Old", type: "cash", closed: true },
  ]).run();
  db.insert(categoryGroups).values([
    { id: "later", name: "Later", sortOrder: 2 },
    { id: "daily", name: "Daily Living", sortOrder: 1 },
    { id: "hidden-group", name: "Hidden", hidden: true },
  ]).run();
  db.insert(categories).values([
    { id: "travel", groupId: "later", name: "Travel", sortOrder: 0 },
    { id: "household", groupId: "daily", name: "Household", sortOrder: 2 },
    { id: "groceries", groupId: "daily", name: "Groceries", sortOrder: 1 },
    { id: "hidden", groupId: "daily", name: "Hidden", hidden: true },
    { id: "salary", groupId: "daily", name: "Salary", isIncome: true },
    { id: "in-hidden-group", groupId: "hidden-group", name: "Unseen" },
  ]).run();
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("bridge authorization", () => {
  it.each([undefined, ""])("stays off when the token is %j", async (value) => {
    vi.stubEnv("SAKU_BRIDGE_TOKEN", value);
    for (const response of [metadata(), await post(receipt), metadata({ authorization: "Bearer " })]) {
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "Bridge is not configured" });
    }
    expect(rows()).toEqual([]);
  });

  it("refuses a missing or wrong token", async () => {
    const attempts: Record<string, string>[] = [{}, { authorization: "Bearer nope" }, { authorization: "Bearer test-tokem" }, { authorization: token }];
    for (const headers of attempts) {
      for (const response of [metadata(headers), await post(receipt, headers)]) {
        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({ error: "Unauthorized" });
      }
    }
    expect(rows()).toEqual([]);
  });
});

it("lists open accounts and visible expense categories in order", async () => {
  const response = metadata();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    currencySymbol: "¥", currencyDecimals: 0,
    accounts: [{ id: "paypay", name: "PayPay", type: "e_wallet", onBudget: true }, { id: "bank", name: "Bank", type: "checking", onBudget: false }],
    categories: [
      { id: "groceries", name: "Groceries", groupId: "daily", groupName: "Daily Living" },
      { id: "household", name: "Household", groupId: "daily", groupName: "Daily Living" },
      { id: "travel", name: "Travel", groupId: "later", groupName: "Later" },
    ],
  });
});

describe("bridge receipts", () => {
  it("creates a single-category transaction without a payee", async () => {
    const response = await post({ ...receipt, status: undefined });
    expect(response.status).toBe(201);
    const [row, ...others] = rows();
    expect(others).toEqual([]);
    expect(await response.json()).toEqual({ status: "created", transactionId: row.id });
    expect(row).toMatchObject({ externalId: receipt.externalId, date: receipt.date, accountId: "paypay", amount: -3480, notes: receipt.notes,
      status: "uncleared", categoryId: "groceries", payeeId: null, kind: "regular", isSplitParent: false });
    expect(db.select().from(payees).all()).toEqual([]);
    expect(cache.revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("creates a split transaction and ignores the parent category", async () => {
    const response = await post({ ...receipt, categoryId: "ignored", splits: splits.map((split) => ({ ...split, status: "reconciled", id: "chosen" })) });
    expect(response.status).toBe(201);
    const { transactionId } = await response.json();
    const parent = rows().find(({ id }) => id === transactionId);
    expect(parent).toMatchObject({ externalId: receipt.externalId, amount: -3480, categoryId: null, payeeId: null, isSplitParent: true });
    const children = rows().filter(({ parentTransactionId }) => parentTransactionId === transactionId).sort((a, b) => a.amount - b.amount);
    expect(children).toMatchObject(splits.map((split) => ({ ...split, externalId: null, status: "uncleared" })));
    expect(children.some(({ id }) => id === "chosen")).toBe(false);
    expect(rows()).toHaveLength(3);
  });

  it("returns the existing transaction when a receipt is sent again", async () => {
    const { transactionId } = await (await post({ ...receipt, splits })).json();
    // The retry still succeeds after the period is reconciled and the account closed.
    db.insert(accountReconciliations).values({ accountId: "paypay", statementDate: "2026-12-27", statementBalance: 0 }).run();
    db.update(accounts).set({ closed: true }).where(eq(accounts.id, "paypay")).run();
    const response = await post({ ...receipt, splits });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "already_exists", transactionId });
    expect(rows()).toHaveLength(3);
  });

  it.each(["uncleared", "cleared"])("refuses a %s receipt in a reconciled period", async (status) => {
    db.insert(accountReconciliations).values({ accountId: "paypay", statementDate: "2026-12-27", statementBalance: 0 }).run();
    const response = await post({ ...receipt, status, payeeName: "Cook Mart" });
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/reconciliation through 2026-12-27/);
    expect(rows()).toEqual([]);
    expect(db.select().from(payees).all()).toEqual([]);
    expect((await post({ ...receipt, date: "2026-12-28" })).status).toBe(201);
  });

  it.each([
    ["blank external ID", { externalId: " " }], ["impossible date", { date: "2026-02-30" }], ["other date format", { date: "27/12/2026" }],
    ["missing account", { accountId: "" }], ["unknown account", { accountId: "nope" }], ["closed account", { accountId: "old" }],
    ["zero amount", { amount: 0 }], ["fractional amount", { amount: -1.5 }], ["text amount", { amount: "-3480" }],
    ["unsafe amount", { amount: -(2 ** 53) }], ["notes that are not text", { notes: 5 }], ["reconciled status", { status: "reconciled" }],
    ["unknown category", { categoryId: "nope" }], ["hidden category", { categoryId: "hidden" }], ["income category", { categoryId: "salary" }],
    ["one split", { splits: [{ amount: -3480, categoryId: "groceries" }] }], ["wrong split total", { splits: [splits[0], { ...splits[1], amount: -501 }] }],
    ["unknown split category", { splits: [splits[0], { ...splits[1], categoryId: "nope" }] }], ["splits that are not a list", { splits: {} }],
  ])("rejects a receipt with: %s", async (_, change) => {
    const response = await post({ ...receipt, ...change });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toEqual(expect.stringMatching(/\S/));
    expect(rows()).toEqual([]);
  });

  it("rejects a body that is not a JSON object", async () => {
    for (const body of ["{", "null", "[]"]) expect((await post(body)).status).toBe(400);
  });

  it("keeps the external ID when the transaction is edited, and keeps the receipt when an Actual import is removed", async () => {
    const { transactionId } = await (await post(receipt)).json();
    saveLedgerEntry(database, { id: transactionId, accountId: "paypay", date: receipt.date, amount: -3000, notes: "Edited", status: "cleared" });
    expect(rows()).toMatchObject([{ externalId: receipt.externalId, amount: -3000 }]);

    db.insert(transactions).values({ id: "imported", externalId: "8f14e45f-ceea-467f", accountId: "paypay", date: receipt.date, amount: -10 }).run();
    const preview = previewActualRemoval(database);
    expect(preview.counts.transactions).toEqual({ remove: 1, keep: 0 });
    removeActualImport(database, preview.token);
    expect(rows().map(({ id }) => id)).toEqual([transactionId]);
  });
});

describe("a receipt that may already be in the ledger", () => {
  const typed = (change = {}) => saveLedgerEntry(database, { accountId: "paypay", date: "2026-12-26", amount: -3480, notes: "Typed by hand",
    status: "cleared", categoryId: "household", ...change });
  const ask = { ...receipt, onDuplicate: "ask" };

  it("adds nothing and reports the match when asked to check", async () => {
    const id = typed({ payeeName: "Cook Mart" });
    const response = await post(ask);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ status: "possible_duplicate", error: expect.stringMatching(/\S/),
      matches: [{ id, date: "2026-12-26", amount: -3480, payee: "Cook Mart", notes: "Typed by hand", categories: ["Household"] }] });
    expect(rows()).toHaveLength(1);
    expect(cache.revalidatePath).not.toHaveBeenCalled();
  });

  it("adds the receipt when not asked to check", async () => {
    typed();
    expect((await post(receipt)).status).toBe(201);
    expect(rows()).toHaveLength(2);
  });

  it("uses the chosen transaction without changing it, and finds it again later", async () => {
    const id = typed();
    const before = rows()[0];
    const response = await post({ ...ask, sameAs: id });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "linked", transactionId: id });
    expect(rows()).toEqual([{ ...before, externalId: receipt.externalId }]);
    expect(await (await post(ask)).json()).toEqual({ status: "already_exists", transactionId: id });
  });

  it("keeps the ID of a transaction that came from somewhere else", async () => {
    const id = typed();
    db.update(transactions).set({ externalId: "8f14e45f-ceea-467f" }).run();
    expect(await (await post({ ...ask, sameAs: id })).json()).toEqual({ status: "linked", transactionId: id });
    expect(rows()).toMatchObject([{ externalId: "8f14e45f-ceea-467f" }]);
  });

  it("can use a transaction in a reconciled period", async () => {
    const id = typed();
    db.insert(accountReconciliations).values({ accountId: "paypay", statementDate: "2026-12-31", statementBalance: 0 }).run();
    expect((await post({ ...ask, sameAs: id })).status).toBe(200);
    expect((await post({ ...receipt, externalId: "pantry-pulse:receipt:43" })).status).toBe(409);
  });

  it.each([["a transaction that no longer matches", { sameAs: "gone" }], ["an unknown choice", { onDuplicate: "maybe" }], ["a blank ID", { sameAs: "" }]])("rejects %s", async (_, change) => {
    typed();
    expect((await post({ ...ask, ...change })).status).toBe(400);
    expect(rows()).toMatchObject([{ externalId: null }]);
  });

  it("looks at the same account and amount within 3 days, closest first", async () => {
    typed({ date: "2026-12-23" });
    typed({ date: "2026-12-31" });
    typed({ amount: 3480 });
    typed({ accountId: "bank", categoryId: null });
    const late = typed({ date: "2026-12-30" });
    const split = typed({ date: "2026-12-26", categoryId: null, splits });
    const { matches } = await (await post(ask)).json();
    expect(matches).toMatchObject([{ id: split, categories: ["Groceries", "Household"] }, { id: late }]);
    expect(matches).toHaveLength(2);
  });

  it("answers the entry forms too", async () => {
    const id = typed();
    const similar = (query: string) => getSimilar(new NextRequest(`http://127.0.0.1:3211/api/similar?${query}`));
    expect(await (await similar("account=paypay&date=2026-12-27&amount=-3480")).json()).toMatchObject({ entries: [{ id }] });
    expect(await (await similar("account=paypay&date=2026-12-27&amount=-3481")).json()).toEqual({ entries: [] });
    for (const query of ["", "account=paypay&date=nope&amount=-1", "account=paypay&date=2026-12-27&amount=1.5"]) expect((await similar(query)).status).toBe(400);
  });
});
