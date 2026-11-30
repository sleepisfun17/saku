import { eq } from "drizzle-orm";
import Database from "better-sqlite3";
import AdmZip from "adm-zip";
import { describe, expect, it } from "vitest";
import { openBudgetDatabase } from "../db";
import { commitActualImport, importedAllocationReferences, previewActualImport } from "../db/actualImport";
import { budgetWorkspace } from "../db/budget";
import { accounts, actualAllocations, categoryRules, payCycles, transactions } from "../db/schema";
import { convertActualAmount, parseActualZip } from "./actualImporter";

function backupFixture(extraSql = "", root = "") {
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
      INSERT INTO accounts VALUES ('checking', 'Checking', 'depository', 0, 0, 0.1, 0), ('savings', 'Savings', 'savings', 1, 0, 0.9, 0),
        ('deleted', 'Deleted', 'cash', 0, 0, 0.4, 1);
      INSERT INTO category_groups VALUES ('needs','Needs',0,0,0), ('income','Income',1,0,0);
      INSERT INTO categories VALUES ('food','Food','needs',0,0,0), ('utilities','Utilities','needs',0,1,0), ('salary','Salary','income',1,0,0),
        ('missing','Old category','needs',0,0,1);
      INSERT INTO payees VALUES ('store','Store',NULL,0), ('to-savings','', 'savings',0), ('to-checking','', 'checking',0);
      INSERT INTO payee_mapping VALUES ('old-store','store');
      INSERT INTO category_mapping VALUES ('old-food','food');
      INSERT INTO transactions VALUES
        ('child2','checking',-50,20250226,'store','utilities','child two',0,1,'split',NULL,0,0,0,0),
        ('split','checking',-100,20250226,'old-store',NULL,'split',1,0,NULL,NULL,0,0,1,0),
        ('child1','checking',-50,20250226,'store','old-food','child one',0,1,'split',NULL,0,1,0,0),
        ('out','checking',-150,20250227,'to-savings','utilities','transfer',0,0,NULL,'in',0,0,0,0),
        ('in','savings',150,20250227,'to-checking',NULL,'transfer',0,0,NULL,NULL,0,1,0,0),
        ('open','checking',10000,20250224,NULL,NULL,'opening',0,0,NULL,NULL,1,1,0,0),
        ('deleted','checking',-800,20250226,NULL,NULL,NULL,0,0,NULL,NULL,0,0,0,1),
        ('unfinished',NULL,NULL,NULL,NULL,NULL,NULL,0,0,NULL,NULL,0,0,0,0);
      INSERT INTO zero_budgets VALUES ('202502-food',202502,'food',12550,0), ('202502-old',202502,'missing',10099,0),
        ('202502-salary',202502,'salary',45678,1);
    `);
    db.exec(extraSql);
    const zip = new AdmZip();
    zip.addFile(`${root}db.sqlite`, db.serialize());
    zip.addFile(`${root}metadata.json`, Buffer.from(JSON.stringify({ id: "demo", budgetName: "Household" })));
    return zip.toBuffer();
  } finally {
    db.close();
  }
}

describe("Actual Budget ZIP import", () => {
  it.each([[12345, 2, 12345], [12345, 0, 123], [12550, 0, 126], [-150, 0, -2], [-49, 0, 0], [1245, 1, 125]])(
    "converts %s cents with precision %s to %s", (amount, scale, result) => expect(convertActualAmount(amount, scale)).toBe(result),
  );

  it("loads Actual fields and mappings, preserving reconciled status, splits and both transfer links", () => {
    const parsed = parseActualZip(backupFixture("", "export/"), 2);
    expect(parsed.name).toBe("Household");
    expect(parsed.accounts).toHaveLength(2);
    expect(parsed.accounts.find(({ id }) => id === "savings")).toMatchObject({ onBudget: false, type: "savings" });
    expect(parsed.categories.find(({ id }) => id === "utilities")).toMatchObject({ hidden: true });
    expect(parsed.transactions).toHaveLength(6);
    expect(parsed.transactions.find(({ id }) => id === "split")).toMatchObject({ status: "reconciled", isSplitParent: true, payeeId: "store" });
    expect(parsed.transactions.find(({ id }) => id === "child1")).toMatchObject({ categoryId: "food", parentTransactionId: "split" });
    expect(parsed.transactions.find(({ id }) => id === "out")).toMatchObject({ transferTransactionId: "in", kind: "transfer" });
    expect(parsed.transactions.find(({ id }) => id === "in")).toMatchObject({ transferTransactionId: "out", kind: "transfer" });
    expect(parsed.transactions.find(({ id }) => id === "open")).toMatchObject({ kind: "opening_balance" });
    expect(parsed.allocations).toEqual([
      { kind: "envelope", externalId: "202502-food", nominalMonth: "2025-02", categoryId: "food", amount: 12550, sourceCarryover: false },
      { kind: "missing_category", externalId: "202502-old", nominalMonth: "2025-02", categoryId: null,
        sourceCategoryId: "missing", sourceCategoryName: "Old category", sourceAmount: 10099, sourceCarryover: false },
      { kind: "income", externalId: "202502-salary", nominalMonth: "2025-02", categoryId: "salary",
        sourceCategoryId: "salary", sourceCategoryName: "Salary", sourceAmount: 45678, sourceCarryover: true },
    ]);
  });

  it("keeps balanced split and transfer totals when reducing precision", () => {
    const parsed = parseActualZip(backupFixture(), 0);
    const children = parsed.transactions.filter(({ parentTransactionId }) => parentTransactionId === "split");
    const parent = parsed.transactions.find(({ id }) => id === "split");
    expect(children.reduce((sum, { amount }) => sum + amount, 0)).toBe(parent?.amount);
    expect(children.map(({ amount }) => amount).sort()).toEqual([-1, 0]);
    expect(parsed.transactions.filter(({ kind }) => kind === "transfer").map(({ amount }) => amount).sort()).toEqual([-2, 2]);
    expect(parsed.roundedAmounts).toBe(5);
  });

  it("reports existing unbalanced splits and preserves their original ledger and category amounts", () => {
    const parsed = parseActualZip(backupFixture("UPDATE transactions SET amount = -200 WHERE id = 'split'"), 2);
    expect(parsed.unbalancedSplits).toBe(1);
    expect(parsed.transactions.find(({ id }) => id === "split")?.amount).toBe(-200);
    expect(parsed.transactions.find(({ id }) => id === "child2")?.amount).toBe(-50);
  });

  it("rejects missing files, a broken archive, invalid currency, and broken parent links", () => {
    const zip = new AdmZip();
    zip.addFile("metadata.json", Buffer.from("{}"));
    expect(() => parseActualZip(zip.toBuffer(), 2)).toThrow(/db.sqlite/);
    expect(() => parseActualZip(Buffer.from("not a zip"), 2)).toThrow();
    expect(() => parseActualZip(backupFixture(), -1)).toThrow(/currency scale/);
    expect(() => parseActualZip(backupFixture("UPDATE transactions SET parent_id = 'absent' WHERE id = 'child2'"), 2)).toThrow(/invalid parent/);
  });

  it("previews without writing, commits to pay cycles, and is idempotent even after a local edit", () => {
    const database = openBudgetDatabase(":memory:");
    const { db, sqlite } = database;
    try {
      const zip = backupFixture();
      const preview = previewActualImport(database, zip);
      expect(preview.counts.transactions).toEqual({ total: 6, new: 6 });
      expect(preview.counts.allocations).toEqual({ total: 3, new: 3 });
      expect(preview.allocationReferences).toEqual({ income: 1, missingCategory: 1 });
      expect(db.select().from(accounts).all()).toEqual([]);
      expect(importedAllocationReferences(database)).toEqual([]);
      expect(() => commitActualImport(database, zip, 2)).toThrow(/precision changed/);
      expect(commitActualImport(database, zip, preview.currencyDecimals).counts).toEqual(preview.counts);
      db.update(accounts).set({ name: "Local edit" }).where(eq(accounts.externalId, "checking")).run();
      const second = commitActualImport(database, zip);
      expect(Object.values(second.counts).every((result) => result.new === 0)).toBe(true);
      expect(db.select().from(accounts).where(eq(accounts.externalId, "checking")).get()?.name).toBe("Local edit");
      expect(db.select().from(categoryRules).all()).toHaveLength(2);
      expect(db.select().from(transactions).where(eq(transactions.externalId, "child2")).get()?.parentTransactionId).toBe("actual:split");
      expect(db.select().from(transactions).where(eq(transactions.externalId, "in")).get()?.transferTransactionId).toBe("actual:out");
      const allocation = db.select().from(actualAllocations).get()!;
      expect(allocation.amount).toBe(126);
      expect(db.select().from(payCycles).where(eq(payCycles.id, allocation.cycleId)).get()).toMatchObject({
        nominalMonth: "2025-02", startDate: "2025-02-25", endDate: "2025-03-24",
      });
      const references = importedAllocationReferences(database);
      expect(references.map(({ allocation }) => allocation)).toMatchObject([
        { cycleId: allocation.cycleId, reason: "missing_category", categoryId: null, sourceAmount: 10099 },
        { cycleId: allocation.cycleId, reason: "income", categoryId: "actual:salary", sourceAmount: 45678 },
      ]);
      expect(budgetWorkspace(database, "2025-02", "2025-02-28").budgeted).toBe(126);
    } finally {
      sqlite.close();
    }
  });

  it("recovers previously skipped rows without duplicating existing allocations or transactions", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      commitActualImport(database, backupFixture("DELETE FROM zero_budgets WHERE category != 'food'"));
      const restored = backupFixture("INSERT INTO zero_budgets VALUES ('202503-no-category',202503,NULL,-501,0)");
      const preview = previewActualImport(database, restored);
      expect(preview.counts.allocations).toEqual({ total: 4, new: 3 });
      expect(preview.counts.transactions.new).toBe(0);
      expect(preview.allocationReferences).toEqual({ income: 1, missingCategory: 2 });
      expect(commitActualImport(database, restored).counts).toEqual(preview.counts);
      expect(previewActualImport(database, restored).allocationReferences).toEqual({ income: 0, missingCategory: 0 });
      expect(importedAllocationReferences(database)[0]).toMatchObject({
        allocation: { sourceCategoryId: null, sourceAmount: -501 }, cycle: { nominalMonth: "2025-03" },
      });
    } finally {
      database.sqlite.close();
    }
  });

  it("restores monthly overspending settings on re-import and retains Saku payday rollover rules", () => {
    const database = openBudgetDatabase(":memory:");
    const { db, sqlite } = database;
    const source = `
      DELETE FROM zero_budgets;
      DELETE FROM transactions;
      INSERT INTO transactions (id, acct, amount, date, category) VALUES
        ('income', 'checking', 1000000, 20250126, 'salary'),
        ('jan-food', 'checking', -5000, 20250126, 'food'),
        ('jan-utilities', 'checking', -12000, 20250126, 'utilities'),
        ('feb-food', 'checking', -14000, 20250226, 'food'),
        ('feb-utilities', 'checking', -6000, 20250226, 'utilities'),
        ('mar-income', 'checking', 0, 20250326, 'salary');
      INSERT INTO zero_budgets VALUES ('jan-food', 202501, 'food', 15000, NULL),
        ('feb-food', 202502, 'food', 0, 1), ('feb-utilities', 202502, 'utilities', 0, 0);
    `;
    const report = (month: string) => budgetWorkspace(database, month, "2025-03-31", { includeCalendar: true });
    const envelope = (month: string, category: string) => report(month).calendar?.rows.find(({ categoryId }) => categoryId === `actual:${category}`);
    try {
      const oldZip = backupFixture(`${source} ALTER TABLE zero_budgets DROP COLUMN carryover;`);
      const newZip = backupFixture(source);
      expect(commitActualImport(database, oldZip).rolloverUpdates).toBe(0);
      expect(report("2025-03").calendar?.available).toBe(9850);
      db.update(transactions).set({ notes: "Reviewed in Saku" }).where(eq(transactions.id, "actual:jan-food")).run();
      const ledger = db.select().from(transactions).all();
      const preview = previewActualImport(database, newZip);
      expect(Object.values(preview.counts).every(({ new: count }) => count === 0)).toBe(true);
      expect(preview.rolloverUpdates).toBe(5);
      expect(commitActualImport(database, newZip).rolloverUpdates).toBe(5);
      expect(commitActualImport(database, newZip).rolloverUpdates).toBe(0);
      expect(db.select().from(transactions).all()).toEqual(ledger);
      expect(db.select().from(actualAllocations).all().map(({ sourceCarryover }) => sourceCarryover)).toEqual([false, true, false]);

      expect(envelope("2025-02", "food")).toMatchObject({ carried: 100, available: -40 });
      expect(envelope("2025-02", "utilities")).toMatchObject({ carried: 0, available: -60 });
      expect(envelope("2025-03", "food")).toMatchObject({ carried: -40, available: -40 });
      expect(envelope("2025-03", "utilities")).toMatchObject({ carried: 0, available: 0 });
      expect(report("2025-03").calendar?.available).toBe(9670);
      expect(report("2025-03").available).toBe(9850);

      db.insert(transactions).values({ id: "new-expense", accountId: "actual:checking", categoryId: "actual:food", amount: -25, date: "2025-04-26" }).run();
      expect(envelope("2025-05", "food")).toMatchObject({ carried: -25, available: -25 });
    } finally {
      sqlite.close();
    }
  });

  it("rolls back an import if inserting a record fails", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      database.db.insert(accounts).values({ id: "actual:savings", name: "Conflicting account", type: "cash" }).run();
      expect(() => commitActualImport(database, backupFixture())).toThrow();
      expect(database.db.select().from(accounts).all().map(({ id }) => id)).toEqual(["actual:savings"]);
      expect(database.db.select().from(transactions).all()).toEqual([]);
    } finally {
      database.sqlite.close();
    }
  });
});
