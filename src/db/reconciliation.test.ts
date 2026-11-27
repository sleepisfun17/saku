import { describe, expect, it } from "vitest";
import { openBudgetDatabase } from ".";
import { lastReconciledDates, reconcileAccount } from "./reconciliation";
import { accountReconciliations, accounts, transactions } from "./schema";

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
});
