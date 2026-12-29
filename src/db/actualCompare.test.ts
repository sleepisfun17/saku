import AdmZip from "adm-zip";
import Database from "better-sqlite3";
import { and, eq, isNull } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { openBudgetDatabase, readSettings } from ".";
import { applyActualCompare, compareWithActual } from "./actualCompare";
import { commitActualImport } from "./actualImport";
import { setAllocation } from "./budget";
import { saveLedgerEntry } from "./ledger";
import { reconcileAccount } from "./reconciliation";
import { accounts, payCycles, transactions } from "./schema";
import { saveSettings } from "./settings";

function buildActualZip(extraSql = ""): Buffer {
  const db = new Database(":memory:");
  try {
    db.exec(`
      CREATE TABLE accounts (id TEXT PRIMARY KEY, name TEXT, type TEXT, offbudget INTEGER, closed INTEGER, sort_order REAL, tombstone INTEGER);
      CREATE TABLE category_groups (id TEXT PRIMARY KEY, name TEXT, is_income INTEGER, hidden INTEGER, tombstone INTEGER);
      CREATE TABLE categories (id TEXT PRIMARY KEY, name TEXT, cat_group TEXT, is_income INTEGER, hidden INTEGER, tombstone INTEGER);
      CREATE TABLE payees (id TEXT PRIMARY KEY, name TEXT, transfer_acct TEXT, tombstone INTEGER);
      CREATE TABLE payee_mapping (id TEXT PRIMARY KEY, targetId TEXT);
      CREATE TABLE category_mapping (id TEXT PRIMARY KEY, transferId TEXT);
      CREATE TABLE transactions (id TEXT PRIMARY KEY, acct TEXT, amount INTEGER, date INTEGER, description TEXT, category TEXT,
        notes TEXT, isParent INTEGER, isChild INTEGER, parent_id TEXT, transferred_id TEXT, starting_balance_flag INTEGER,
        cleared INTEGER, reconciled INTEGER, tombstone INTEGER);
      CREATE TABLE zero_budgets (id TEXT PRIMARY KEY, month INTEGER, category TEXT, amount INTEGER, carryover INTEGER);

      INSERT INTO accounts VALUES
        ('act-checking', 'Checking', 'depository', 0, 0, 0.1, 0),
        ('act-savings', 'Savings', 'savings', 1, 0, 0.2, 0);
      INSERT INTO category_groups VALUES ('act-needs', 'Needs', 0, 0, 0);
      INSERT INTO categories VALUES
        ('act-food', 'Food', 'act-needs', 0, 0, 0),
        ('act-util', 'Utilities', 'act-needs', 0, 0, 0);
      INSERT INTO payees VALUES
        ('act-store', 'Store', NULL, 0),
        ('act-to-sav', '', 'act-savings', 0),
        ('act-to-chk', '', 'act-checking', 0);
      INSERT INTO transactions VALUES
        ('act-open', 'act-checking', 100000, 20261201, NULL, NULL, 'Opening', 0, 0, NULL, NULL, 1, 1, 0, 0),
        ('act-tx1', 'act-checking', -2500, 20261205, 'act-store', 'act-food', 'Lunch', 0, 0, NULL, NULL, 0, 1, 0, 0),
        ('act-sp', 'act-checking', -5000, 20261206, 'act-store', NULL, 'Split', 1, 0, NULL, NULL, 0, 1, 0, 0),
        ('act-sc1', 'act-checking', -3000, 20261206, 'act-store', 'act-food', 'Part 1', 0, 1, 'act-sp', NULL, 0, 1, 0, 0),
        ('act-sc2', 'act-checking', -2000, 20261206, 'act-store', 'act-util', 'Part 2', 0, 1, 'act-sp', NULL, 0, 1, 0, 0),
        ('act-tr-out', 'act-checking', -10000, 20261207, 'act-to-sav', 'act-util', 'Move', 0, 0, NULL, 'act-tr-in', 0, 1, 0, 0),
        ('act-tr-in', 'act-savings', 10000, 20261207, 'act-to-chk', NULL, 'Move', 0, 0, NULL, 'act-tr-out', 0, 1, 0, 0);
      INSERT INTO zero_budgets VALUES
        ('202612-act-food', 202612, 'act-food', 40000, 0),
        ('202612-act-util', 202612, 'act-util', 15000, 0);
      ${extraSql}
    `);
    const zip = new AdmZip();
    zip.addFile("db.sqlite", db.serialize());
    zip.addFile("metadata.json", Buffer.from(JSON.stringify({ budgetName: "Test Actual" })));
    return zip.toBuffer();
  } finally {
    db.close();
  }
}

describe("actualCompare DB integration", () => {
  it("reports zero differences immediately after importing an Actual ZIP", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      const zip = buildActualZip();
      commitActualImport(database, zip);

      const report = compareWithActual(database, zip);
      expect(report.transactions.changed).toHaveLength(0);
      expect(report.transactions.onlyInActual).toHaveLength(0);
      expect(report.transactions.onlyInSaku).toHaveLength(0);
      expect(report.assignments.differentAmounts).toHaveLength(0);
    } finally {
      database.sqlite.close();
    }
  });

  it("detects and applies changed transaction, split, transfer, and assignment", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      const zip = buildActualZip();
      commitActualImport(database, zip);

      // Modify tx1 in Saku
      const tx1 = database.db.select().from(transactions).where(eq(transactions.externalId, "act-tx1")).get()!;
      saveLedgerEntry(database, {
        id: tx1.id,
        accountId: tx1.accountId,
        date: "2026-12-05",
        amount: -2900,
        payeeName: "Store",
        categoryId: tx1.categoryId,
        notes: "Edited in Saku",
        status: "uncleared",
      });

      // Modify assignment in Saku
      const cycle = database.db.select().from(payCycles).where(eq(payCycles.nominalMonth, "2026-12")).get()!;
      setAllocation(database, cycle.id, tx1.categoryId!, 50000);

      const report = compareWithActual(database, zip);
      expect(report.transactions.changed).toHaveLength(1);
      expect(report.transactions.changed[0].sakuId).toBe(tx1.id);
      expect(report.assignments.differentAmounts).toHaveLength(1);

      // Apply Actual's version
      const after = applyActualCompare(database, zip, report.digest, {
        useActualChanged: [tx1.id],
        useActualAssignments: [{ cycleId: cycle.id, categoryId: tx1.categoryId! }],
      });
      expect(after.transactions.changed).toHaveLength(0);
      expect(after.assignments.differentAmounts).toHaveLength(0);
    } finally {
      database.sqlite.close();
    }
  });

  it("sees a transfer saved in Saku as the same, unless it goes to another account", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      commitActualImport(database, buildActualZip());
      const zip = buildActualZip("UPDATE transactions SET amount = -10100 WHERE id = 'act-tr-out'; UPDATE transactions SET amount = 10100 WHERE id = 'act-tr-in';");
      const report = compareWithActual(database, zip);
      expect(report.transactions.changed.map(({ changedFields }) => changedFields)).toEqual([["amount"], ["amount"]]);
      const after = applyActualCompare(database, zip, report.digest, { useActualChanged: report.transactions.changed.map(({ sakuId }) => sakuId) });
      expect(after.transactions.changed.map((c) => [c.accountName, c.changedFields, c.saku, c.actual])).toEqual([]);

      const other = "other-account";
      database.db.insert(accounts).values({ id: other, name: "Other", type: "cash" }).run();
      const out = database.db.select().from(transactions).where(eq(transactions.externalId, "act-tr-out")).get()!;
      saveLedgerEntry(database, { ...out, externalId: undefined, transferAccountId: other });
      const moved = compareWithActual(database, zip).transactions.changed.find(({ sakuId }) => sakuId === out.id);
      expect(moved?.changedFields).toContain("payee");
    } finally {
      database.sqlite.close();
    }
  });

  it("adds new transfer pairs from Actual and deletes removed transactions via ledger rules", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      const initialZip = buildActualZip();
      commitActualImport(database, initialZip);

      // Delete act-tx1 in Saku? No, add a new transfer in a newer Actual ZIP, and delete act-tx1 in the newer Actual ZIP
      const newerZip = buildActualZip(`
        DELETE FROM transactions WHERE id = 'act-tx1';
        INSERT INTO transactions VALUES
          ('act-new-out', 'act-checking', -5000, 20261208, 'act-to-sav', 'act-util', 'New transfer', 0, 0, NULL, 'act-new-in', 0, 1, 0, 0),
          ('act-new-in', 'act-savings', 5000, 20261208, 'act-to-chk', NULL, 'New transfer', 0, 0, NULL, 'act-new-out', 0, 1, 0, 0);
      `);

      const report = compareWithActual(database, newerZip);
      expect(report.transactions.onlyInSaku.map((s) => s.sakuId)).toHaveLength(1);
      expect(report.transactions.onlyInSaku[0].deletedInActual).toBe(true);
      // Transfer pair should appear in onlyInActual
      expect(report.transactions.onlyInActual.map((a) => a.actualId).sort()).toEqual(["act-new-in", "act-new-out"]);

      const after = applyActualCompare(database, newerZip, report.digest, {
        addFromActual: ["act-new-out"],
        deleteFromSaku: [report.transactions.onlyInSaku[0].sakuId],
      });
      expect(after.transactions.onlyInSaku).toHaveLength(0);
      expect(after.transactions.onlyInActual).toHaveLength(0);
    } finally {
      database.sqlite.close();
    }
  });

  it("locks reconciled transactions covered by a statement", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      const zip = buildActualZip();
      commitActualImport(database, zip);

      const checking = database.db.select().from(accounts).where(eq(accounts.externalId, "act-checking")).get()!;
      const tx1 = database.db.select().from(transactions).where(eq(transactions.externalId, "act-tx1")).get()!;
      saveLedgerEntry(database, {
        id: tx1.id,
        accountId: tx1.accountId,
        date: "2026-12-05",
        amount: -2600,
        payeeName: "Store",
        categoryId: tx1.categoryId,
        notes: "Lunch",
        status: "cleared",
      });
      const checkingRows = database.db
        .select({ id: transactions.id, amount: transactions.amount })
        .from(transactions)
        .where(and(eq(transactions.accountId, checking.id), isNull(transactions.parentTransactionId)))
        .all();
      const checkingCleared = checkingRows.map((r) => r.id);
      const balance = checkingRows.reduce((sum, r) => sum + r.amount, 0);
      reconcileAccount(
        database,
        {
          accountId: checking.id,
          date: "2026-12-10",
          balance,
          clearedIds: checkingCleared,
        },
        "2026-12-10",
      );

      const report = compareWithActual(database, zip);
      expect(report.transactions.changed).toHaveLength(1);
      expect(report.transactions.changed[0].locked).toBe(true);
      expect(() =>
        applyActualCompare(database, zip, report.digest, { useActualChanged: [tx1.id] }),
      ).toThrow();
    } finally {
      database.sqlite.close();
    }
  });

  it("rebuilds past cycles and keeps imported assignments when payday is changed with 'all' after import", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      const zip = buildActualZip();
      commitActualImport(database, zip);

      const beforeCycle = database.db.select().from(payCycles).where(eq(payCycles.nominalMonth, "2026-12")).get()!;
      expect(beforeCycle.startDate).toBe("2026-12-25");

      const current = readSettings(database);
      saveSettings(database, { ...current, paydayDay: 10 }, "2026-12-14", "all");

      const afterCycle = database.db.select().from(payCycles).where(eq(payCycles.nominalMonth, "2026-12")).get()!;
      expect(afterCycle.id).toBe(beforeCycle.id);
      expect(afterCycle.startDate).toBe("2026-12-10");

      const report = compareWithActual(database, zip);
      expect(report.assignments.differentAmounts).toHaveLength(0);
    } finally {
      database.sqlite.close();
    }
  });
});
