import { describe, expect, it } from "vitest";
import { openBudgetDatabase } from ".";
import { saveLedgerEntry } from "./ledger";
import { lastReconciledDates, reconcileAccount } from "./reconciliation";
import { previewActualRemoval, removeActualImport } from "./removeActualImport";
import { accountReconciliations, accounts, statementMatches, transactions } from "./schema";

describe("statement reconciliation", () => {
  it("saves a matching statement atomically and marks only the selected account through its date", () => {
    const database = openBudgetDatabase(":memory:");
    const { db, sqlite } = database;
    try {
      const date = "2026-11-27";
      const today = "2026-11-28";
      db.insert(accounts).values([{ id: "bank", name: "Bank", type: "checking" }, { id: "cash", name: "Cash", type: "cash" }]).run();
      db.insert(transactions).values([
        { id: "opening", date: "2026-11-10", accountId: "bank", amount: 10000, status: "reconciled" },
        { id: "transfer", date, accountId: "bank", amount: -500, status: "cleared", kind: "transfer" },
        { id: "counterpart", date, accountId: "cash", amount: 500, status: "cleared", kind: "transfer", transferTransactionId: "transfer" },
        { id: "parent", date, accountId: "bank", amount: -1500, isSplitParent: true },
        { id: "child-one", date, accountId: "bank", amount: -1000, parentTransactionId: "parent" },
        { id: "child-two", date, accountId: "bank", amount: -500, parentTransactionId: "parent" },
        { id: "unchecked", date, accountId: "bank", amount: -300, status: "cleared" },
        { id: "future", date: "2026-11-28", accountId: "bank", amount: -900, status: "cleared" },
      ]).run();
      const input = { date, accountId: "bank", balance: 8000, clearedIds: ["transfer", "parent"], uncheckedIds: ["unchecked"] };
      const before = db.select().from(transactions).all();
      expect(() => reconcileAccount(database, { ...input, balance: 7999 }, today)).toThrow(/must match/);
      expect(() => reconcileAccount(database, { ...input, uncheckedIds: [] }, today)).toThrow(/transactions changed/);
      expect(() => reconcileAccount(database, { ...input, date: "2026-11-29" }, today)).toThrow(/earlier statement date/);
      expect(db.select().from(transactions).all()).toEqual(before);
      expect(lastReconciledDates(database)).toEqual({});

      reconcileAccount(database, input, today);
      reconcileAccount(database, input, today);
      expect(lastReconciledDates(database)).toEqual({ bank: date });
      expect(db.select().from(accountReconciliations).all()).toEqual([{ accountId: "bank", statementDate: date, statementBalance: 8000 }]);
      const statuses = Object.fromEntries(db.select().from(transactions).all().map(({ id, status }) => [id, status]));
      expect(statuses).toMatchObject({ transfer: "reconciled", parent: "reconciled", "child-one": "reconciled", "child-two": "reconciled",
        unchecked: "uncleared", future: "cleared", counterpart: "cleared" });
    } finally {
      sqlite.close();
    }
  });

  it("protects reconciled roots on both sides of a transfer while accepting notes", () => {
    const database = openBudgetDatabase(":memory:");
    const { db, sqlite } = database;
    try {
      db.insert(accounts).values([{ id: "bank", name: "Bank", type: "checking" }, { id: "cash", name: "Cash", type: "cash" }]).run();
      const entry = { date: "2026-11-24", accountId: "bank", amount: -500, transferAccountId: "cash", notes: "", status: "cleared" as const };
      const id = saveLedgerEntry(database, entry);
      const counterpart = db.select().from(transactions).all().find(({ accountId }) => accountId === "cash")!;
      reconcileAccount(database, { accountId: "cash", date: entry.date, balance: 500, clearedIds: [counterpart.id] }, entry.date);

      const before = db.select().from(transactions).all();
      expect(() => saveLedgerEntry(database, { ...entry, id, amount: -600 })).toThrow(/saved reconciliation/);
      expect(() => saveLedgerEntry(database, { ...entry, id: counterpart.id, accountId: "cash", transferAccountId: "bank", amount: 500 }))
        .toThrow(/saved reconciliation/);
      expect(() => saveLedgerEntry(database, { ...entry, accountId: "cash", transferAccountId: undefined, status: "reconciled" }))
        .toThrow(/saved reconciliation/);
      expect(db.select().from(transactions).all()).toEqual(before);
      saveLedgerEntry(database, { ...entry, id, notes: "Bank reference" });
      expect(db.select().from(transactions).all().find((row) => row.id === counterpart.id)).toMatchObject({
        amount: 500, status: "reconciled", notes: "Bank reference",
      });
    } finally { sqlite.close(); }
  });

  it("protects statement match identity and allows imported clearance without a saved checkpoint", () => {
    const database = openBudgetDatabase(":memory:");
    const { db, sqlite } = database;
    try {
      db.insert(accounts).values([{ id: "bank", name: "Bank", type: "checking" }, { id: "cash", name: "Cash", type: "cash" }]).run();
      const entry = { date: "2026-11-24", accountId: "bank", amount: -500, notes: "", status: "reconciled" as const };
      db.insert(transactions).values({ ...entry, id: "imported", externalId: "a1" }).run();
      saveLedgerEntry(database, { ...entry, id: "imported", amount: -550 });
      db.insert(statementMatches).values({ accountId: "bank", transactionId: "imported", sourceKey: "source-row" }).run();

      const matched = { ...entry, id: "imported", amount: -550 };
      expect(() => saveLedgerEntry(database, { ...matched, accountId: "cash" })).toThrow(/matched to a bank statement/);
      expect(() => saveLedgerEntry(database, { ...matched, amount: -600 })).toThrow(/matched to a bank statement/);
      expect(() => saveLedgerEntry(database, { ...matched, date: "2026-11-25" })).toThrow(/matched to a bank statement/);
      saveLedgerEntry(database, { ...matched, notes: "Review complete" });
      expect(db.select().from(transactions).get()).toMatchObject({ accountId: "bank", amount: -550, notes: "Review complete" });
    } finally { sqlite.close(); }
  });

  it("guards saved totals against another reconciliation and retains contributing Actual split families", () => {
    const database = openBudgetDatabase(":memory:");
    const { db, sqlite } = database;
    try {
      const date = "2026-11-24";
      const today = "2026-11-28";
      db.insert(accounts).values({ id: "bank", externalId: "actual-bank", name: "Bank", type: "checking" }).run();
      db.insert(transactions).values([
        { id: "parent", externalId: "root", accountId: "bank", date, amount: 500, isSplitParent: true },
        { id: "child-a", externalId: "a", accountId: "bank", date, amount: 200, parentTransactionId: "parent" },
        { id: "child-b", externalId: "b", accountId: "bank", date, amount: 300, parentTransactionId: "parent" },
        { id: "unmatched", externalId: "u", accountId: "bank", date, amount: 100 },
        { id: "after-statement", externalId: "after", accountId: "bank", date: "2026-11-29", amount: 100, status: "reconciled" },
      ]).run();
      reconcileAccount(database, { accountId: "bank", date, balance: 500, clearedIds: ["parent"] }, today);
      expect(() => reconcileAccount(database, { accountId: "bank", date: today, balance: 600, clearedIds: ["unmatched"] }, today))
        .toThrow(/saved reconciliation/);
      expect(lastReconciledDates(database)).toEqual({ bank: date });

      const preview = previewActualRemoval(database);
      expect(preview.counts.transactions).toEqual({ remove: 2, keep: 3 });
      removeActualImport(database, preview.token);
      expect(db.select().from(transactions).all().map(({ id }) => id).sort()).toEqual(["child-a", "child-b", "parent"]);
      expect(db.select().from(accountReconciliations).get()).toMatchObject({ accountId: "bank", statementBalance: 500 });
    } finally { sqlite.close(); }
  });
});
