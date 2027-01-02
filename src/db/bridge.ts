import { and, eq, isNull } from "drizzle-orm";
import { readSettings, type BudgetDatabase } from ".";
import { saveLedgerEntry } from "./ledger";
import { assertReconciliationsUnaffected } from "./reconciliation";
import { accounts, categories, categoryGroups, transactions } from "./schema";
import { similarEntries } from "./similarEntries";

export type BridgeReceipt = {
  externalId: string; date: string; accountId: string; payeeName: string; amount: number; notes: string;
  status: "uncleared" | "cleared"; categoryId?: string;
  splits: { amount: number; categoryId: string | null; notes: string }[];
};

/** What to do when the receipt may already be in the ledger: add it anyway, ask first, or use the entry with this ID. */
export type OnSimilar = "add" | "ask" | { sameAs: string };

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
export function createBridgeReceipt(database: BudgetDatabase, receipt: BridgeReceipt, onSimilar: OnSimilar = "add") {
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const existing = db.select({ id: transactions.id }).from(transactions).where(eq(transactions.externalId, receipt.externalId)).get();
    if (existing) return { status: "already_exists" as const, transactionId: existing.id };

    const available = new Set(bridgeMetadata(database).categories.map(({ id }) => id));
    for (const categoryId of [receipt.categoryId, ...receipt.splits.map((split) => split.categoryId)]) {
      if (categoryId && !available.has(categoryId)) throw new RangeError(`Category "${categoryId}" is not an available expense category.`);
    }
    const similar = onSimilar === "add" ? [] : similarEntries(database, receipt);
    if (typeof onSimilar === "object") {
      const { sameAs } = onSimilar;
      if (!similar.some(({ id }) => id === sameAs)) throw new RangeError("That transaction no longer matches the receipt. Send it again to check.");
      // Remembered, so sending the receipt again finds this entry. One that came from somewhere else keeps its own ID.
      db.update(transactions).set({ externalId: receipt.externalId }).where(and(eq(transactions.id, sameAs), isNull(transactions.externalId))).run();
      return { status: "linked" as const, transactionId: sameAs };
    }
    if (similar.length) return { status: "possible_duplicate" as const, matches: similar };
    const transactionId = saveLedgerEntry(database, { ...receipt, useBackupAccount: true });
    // The ledger allows uncleared entries in a reconciled period. A receipt sent there is refused, and the save rolls back.
    assertReconciliationsUnaffected(database, [{ accountId: receipt.accountId, date: receipt.date, status: "reconciled" }]);
    return { status: "created" as const, transactionId };
  }).immediate();
}
