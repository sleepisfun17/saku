import { and, eq } from "drizzle-orm";
import { readSettings, type BudgetDatabase } from ".";
import { saveLedgerEntry } from "./ledger";
import { assertReconciliationsUnaffected } from "./reconciliation";
import { accounts, categories, categoryGroups, transactions } from "./schema";

export type BridgeReceipt = {
  externalId: string; date: string; accountId: string; payeeName: string; amount: number; notes: string;
  status: "uncleared" | "cleared"; categoryId?: string;
  splits: { amount: number; categoryId: string | null; notes: string }[];
};

export function bridgeMetadata(database: BudgetDatabase) {
  const { db } = database;
  const { currencySymbol, currencyDecimals } = readSettings(database);
  return {
    currencySymbol,
    currencyDecimals,
    accounts: db.select({ id: accounts.id, name: accounts.name, type: accounts.type, onBudget: accounts.onBudget })
      .from(accounts).where(eq(accounts.closed, false)).orderBy(accounts.sortOrder, accounts.name).all(),
    categories: db.select({ id: categories.id, name: categories.name, groupId: categoryGroups.id, groupName: categoryGroups.name })
      .from(categories).innerJoin(categoryGroups, eq(categories.groupId, categoryGroups.id))
      .where(and(eq(categories.hidden, false), eq(categories.isIncome, false), eq(categoryGroups.hidden, false)))
      .orderBy(categoryGroups.sortOrder, categoryGroups.name, categories.sortOrder, categories.name).all(),
  };
}

/** Saves a receipt once per `externalId`. Sending it again returns the transaction that already exists. */
export function createBridgeReceipt(database: BudgetDatabase, receipt: BridgeReceipt) {
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const existing = db.select({ id: transactions.id }).from(transactions).where(eq(transactions.externalId, receipt.externalId)).get();
    if (existing) return { status: "already_exists" as const, transactionId: existing.id };

    const available = new Set(bridgeMetadata(database).categories.map(({ id }) => id));
    for (const categoryId of [receipt.categoryId, ...receipt.splits.map((split) => split.categoryId)]) {
      if (categoryId && !available.has(categoryId)) throw new RangeError(`Category "${categoryId}" is not an available expense category.`);
    }
    const transactionId = saveLedgerEntry(database, receipt);
    // The ledger allows uncleared entries in a reconciled period. A receipt sent there is refused, and the save rolls back.
    assertReconciliationsUnaffected(database, [{ accountId: receipt.accountId, date: receipt.date, status: "reconciled" }]);
    return { status: "created" as const, transactionId };
  }).immediate();
}
