import { createHash } from "node:crypto";
import type { BudgetDatabase } from ".";
import { accounts, actualAllocationReferences, actualAllocations, categories, categoryGroups, payees, transactions } from "./schema";
import { isActualExternalId } from "../domain/externalId";
import { userError } from "../i18n/errors";

type Entry = typeof transactions.$inferSelect;
type ImportedRow = { id: string; externalId: string | null };

function retainedTransactionIds({ sqlite }: BudgetDatabase, ledger: Entry[]) {
  const links = new Map<string, Set<string>>();
  for (const { id } of ledger) links.set(id, new Set());
  for (const { id, parentTransactionId, transferTransactionId, coversTransactionId } of ledger) {
    for (const linkedId of [parentTransactionId, transferTransactionId, coversTransactionId]) {
      if (linkedId === null) continue;
      links.get(id)?.add(linkedId);
      links.get(linkedId)?.add(id);
    }
  }

  const retained = new Set(sqlite.prepare(`
    SELECT entry.id FROM transactions entry
      WHERE entry.status = 'reconciled' AND entry.parent_transaction_id IS NULL
        AND EXISTS (
          SELECT 1 FROM account_reconciliations statement
          WHERE statement.account_id = entry.account_id AND statement.statement_date >= entry.date
        )
    UNION SELECT transaction_id FROM planned_cash_entries WHERE transaction_id IS NOT NULL
    UNION SELECT transaction_id FROM recurring_cash_resolutions WHERE transaction_id IS NOT NULL
    UNION SELECT transaction_id FROM statement_matches
    UNION SELECT transaction_id FROM utang_records WHERE transaction_id IS NOT NULL
    UNION SELECT transaction_id FROM utang_payments WHERE transaction_id IS NOT NULL
  `).pluck().all() as string[]);

  // Receipts from the bridge have an external ID too, but did not come from Actual.
  for (const { id, externalId } of ledger) if (!isActualExternalId(externalId)) retained.add(id);

  // Iterating a set visits newly added IDs, keeping entire split and transfer families together.
  for (const id of retained) {
    for (const linkedId of links.get(id) ?? []) retained.add(linkedId);
  }
  return retained;
}

function importedRows<T extends ImportedRow>(rows: T[], retain: ReadonlySet<string | null>) {
  const imported = rows.filter(({ externalId }) => externalId !== null);
  const remove = imported.filter(({ id }) => !retain.has(id));
  return { remove, kept: imported.length - remove.length };
}

function removalPlan(database: BudgetDatabase) {
  const { db, sqlite } = database;
  const ledger = db.select().from(transactions).orderBy(transactions.id).all();
  const transactionIds = retainedTransactionIds(database, ledger);
  const keptLedger = ledger.filter(({ id }) => transactionIds.has(id));
  const requiredPayees = new Set<string | null>(sqlite.prepare("SELECT payee_id FROM payee_rules").pluck().all() as string[]);
  const requiredAccounts = new Set<string | null>(sqlite.prepare(`
    SELECT account_id FROM planned_cash_entries
    UNION SELECT account_id FROM recurring_cash_entries
    UNION SELECT account_id FROM account_reconciliations
    UNION SELECT account_id FROM statement_matches
    UNION SELECT account_id FROM utang_account_links
    UNION SELECT id FROM accounts WHERE sidebar_group_id IS NOT NULL OR sidebar_order IS NOT NULL
  `).pluck().all() as string[]);
  const requiredCategories = new Set<string | null>(sqlite.prepare(`
    SELECT category_id FROM planned_cash_entries
    UNION SELECT category_id FROM recurring_cash_entries
    UNION SELECT category_id FROM budget_allocations
    UNION SELECT category_id FROM payee_rules
    UNION SELECT category_id FROM category_rule_history
    UNION SELECT sweep_target_id FROM category_rule_history
    UNION SELECT sweep_target_id FROM category_rules
    UNION SELECT category_id FROM category_rules
      WHERE rollover_mode <> 'carry_over' OR funding_goal_type <> 'none' OR is_fixed_bill = 1
  `).pluck().all() as (string | null)[]);

  for (const entry of keptLedger) {
    requiredPayees.add(entry.payeeId);
    requiredAccounts.add(entry.accountId);
    requiredCategories.add(entry.categoryId);
  }

  const payeeRows = db.select().from(payees).orderBy(payees.id).all();
  for (const payee of payeeRows) {
    if (payee.externalId === null || requiredPayees.has(payee.id)) requiredAccounts.add(payee.transferAccountId);
  }
  const categoryRows = db.select().from(categories).orderBy(categories.id).all();
  const requiredGroups = new Set(categoryRows.filter(({ externalId, id }) => externalId === null || requiredCategories.has(id))
    .map(({ groupId }) => groupId));

  const records = {
    transactions: importedRows(ledger.filter(({ externalId }) => isActualExternalId(externalId)), transactionIds),
    allocations: { remove: db.select().from(actualAllocations).orderBy(actualAllocations.externalId).all(), kept: 0 },
    references: { remove: db.select().from(actualAllocationReferences).orderBy(actualAllocationReferences.externalId).all(), kept: 0 },
    accounts: importedRows(db.select().from(accounts).orderBy(accounts.id).all(), requiredAccounts),
    categories: importedRows(categoryRows, requiredCategories),
    groups: importedRows(db.select().from(categoryGroups).orderBy(categoryGroups.id).all(), requiredGroups),
    payees: importedRows(payeeRows, requiredPayees),
    rolloverSettings: { remove: categoryRows.filter(({ externalId, actualRolloverThroughCycleId }) =>
      externalId !== null && actualRolloverThroughCycleId !== null), kept: 0 },
  };
  const keys = Object.keys(records) as (keyof typeof records)[];
  const counts = Object.fromEntries(keys.map((key) => [key, { remove: records[key].remove.length, keep: records[key].kept }])) as
    Record<keyof typeof records, { remove: number; keep: number }>;
  const token = createHash("sha256").update(JSON.stringify(records)).digest("hex");
  return { records, counts, token };
}

export function previewActualRemoval(database: BudgetDatabase) {
  return database.sqlite.transaction(() => {
    const { counts, token } = removalPlan(database);
    return { counts, token };
  })();
}

export function removeActualImport(database: BudgetDatabase, expectedToken: string) {
  const { sqlite } = database;
  return sqlite.transaction(() => {
    const { records, counts, token } = removalPlan(database);
    if (token !== expectedToken) throw userError("errors.import.removalChanged");

    const removeTransaction = sqlite.prepare("DELETE FROM transactions WHERE id = ?");
    for (const { id } of records.transactions.remove) removeTransaction.run(id);
    sqlite.prepare("DELETE FROM actual_allocations").run();
    sqlite.prepare("DELETE FROM actual_allocation_references").run();
    sqlite.prepare("UPDATE categories SET actual_rollover_through_cycle_id = NULL WHERE external_id IS NOT NULL AND actual_rollover_through_cycle_id IS NOT NULL").run();

    const removePayee = sqlite.prepare("DELETE FROM payees WHERE id = ?");
    for (const { id } of records.payees.remove) removePayee.run(id);
    const removeAccount = sqlite.prepare("DELETE FROM accounts WHERE id = ?");
    for (const { id } of records.accounts.remove) removeAccount.run(id);
    const removeCategoryRule = sqlite.prepare("DELETE FROM category_rules WHERE category_id = ?");
    const removeCategory = sqlite.prepare("DELETE FROM categories WHERE id = ?");
    for (const { id } of records.categories.remove) {
      removeCategoryRule.run(id);
      removeCategory.run(id);
    }
    const removeGroup = sqlite.prepare("DELETE FROM category_groups WHERE id = ?");
    for (const { id } of records.groups.remove) removeGroup.run(id);
    return { counts };
  }).immediate();
}
