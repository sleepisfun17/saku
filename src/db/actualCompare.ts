import { createHash, randomUUID } from "node:crypto";
import { readSettings, type BudgetDatabase } from "./index";
import { parseActualZip, type ActualBackup } from "@/domain/actualImporter";
import {
  compareAssignments,
  compareTransactions,
  type AssignmentCompareResult,
  type CompareFilters,
  type CompareSakuTransaction,
  type TransactionCompareResult,
} from "@/domain/actualCompare";

export interface ActualCompareReport {
  name: string;
  digest: string;
  currencyDecimals: number;
  transactions: TransactionCompareResult;
  assignments: AssignmentCompareResult;
}

function loadLockedTransactionIds(database: BudgetDatabase): Map<string, string> {
  const locked = new Map<string, string>();
  const rows = database.sqlite
    .prepare(
      `SELECT id, 'reconciled' AS reason FROM transactions WHERE status = 'reconciled' AND parent_transaction_id IS NULL
       UNION ALL
       SELECT transaction_id AS id, 'utang' AS reason FROM utang_records WHERE transaction_id IS NOT NULL
       UNION ALL
       SELECT transaction_id AS id, 'utang' AS reason FROM utang_payments WHERE transaction_id IS NOT NULL
       UNION ALL
       SELECT transaction_id AS id, 'schedule' AS reason FROM recurring_cash_resolutions WHERE transaction_id IS NOT NULL
       UNION ALL
       SELECT transaction_id AS id, 'statement' AS reason FROM statement_matches WHERE transaction_id IS NOT NULL`,
    )
    .all() as Array<{ id: string; reason: string }>;

  for (const row of rows) {
    if (!locked.has(row.id)) locked.set(row.id, row.reason);
  }
  return locked;
}

function computeCompareDigest(input: Buffer, transactions: TransactionCompareResult, assignments: AssignmentCompareResult): string {
  const hash = createHash("sha256");
  hash.update(input);
  hash.update(JSON.stringify({
    changed: transactions.changed.map((c) => [c.sakuId, c.actualId, c.changedFields]),
    onlyInActual: transactions.onlyInActual.map((a) => a.actualId),
    onlyInSaku: transactions.onlyInSaku.map((s) => s.sakuId),
    differentAmounts: assignments.differentAmounts.map((d) => [d.cycleId, d.categoryId, d.sakuAmount, d.actualAmount]),
  }));
  return hash.digest("hex");
}

export function compareWithActual(
  database: BudgetDatabase,
  input: Buffer,
  filters?: CompareFilters,
): ActualCompareReport {
  const { currencyDecimals } = readSettings(database);
  const actualBackup: ActualBackup = parseActualZip(input, currencyDecimals);

  const sakuAccounts = database.sqlite
    .prepare("SELECT id, name, external_id AS externalId FROM accounts ORDER BY sort_order, name")
    .all() as Array<{ id: string; name: string; externalId: string | null }>;

  const sakuCategories = database.sqlite
    .prepare("SELECT id, name, external_id AS externalId FROM categories ORDER BY sort_order, name")
    .all() as Array<{ id: string; name: string; externalId: string | null }>;

  const sakuPayees = database.sqlite
    .prepare("SELECT id, name, external_id AS externalId FROM payees ORDER BY name")
    .all() as Array<{ id: string; name: string; externalId: string | null }>;

  const lockedMap = loadLockedTransactionIds(database);

  const rawTx = database.sqlite
    .prepare(
      `SELECT id, external_id AS externalId, account_id AS accountId, category_id AS categoryId,
              payee_id AS payeeId, date, amount, notes, status, kind,
              transfer_account_id AS transferAccountId, transfer_transaction_id AS transferTransactionId,
              is_split_parent AS isSplitParent, parent_transaction_id AS parentTransactionId
       FROM transactions`,
    )
    .all() as Array<{
    id: string;
    externalId: string | null;
    accountId: string;
    categoryId: string | null;
    payeeId: string | null;
    date: string;
    amount: number;
    notes: string | null;
    status: string;
    kind: string;
    transferAccountId: string | null;
    transferTransactionId: string | null;
    isSplitParent: number;
    parentTransactionId: string | null;
  }>;

  const sakuTransactions: CompareSakuTransaction[] = rawTx.map((tx) => ({
    id: tx.id,
    externalId: tx.externalId,
    accountId: tx.accountId,
    categoryId: tx.categoryId,
    payeeId: tx.payeeId,
    date: tx.date,
    amount: tx.amount,
    notes: tx.notes,
    cleared: tx.status === "cleared" || tx.status === "reconciled",
    kind: tx.kind,
    transferAccountId: tx.transferAccountId,
    transferTransactionId: tx.transferTransactionId,
    isSplitParent: Boolean(tx.isSplitParent),
    parentTransactionId: tx.parentTransactionId,
    locked: lockedMap.has(tx.id),
    lockReason: lockedMap.get(tx.id) ?? null,
  }));

  const sakuCycles = database.sqlite
    .prepare("SELECT id, start_date AS startDate, end_date AS endDate FROM pay_cycles ORDER BY start_date DESC")
    .all() as Array<{ id: string; startDate: string; endDate: string }>;

  const sakuAllocations = database.sqlite
    .prepare("SELECT pay_cycle_id AS payCycleId, category_id AS categoryId, assigned_amount AS assignedAmount FROM budget_allocations")
    .all() as Array<{ payCycleId: string; categoryId: string; assignedAmount: number }>;

  const transactions = compareTransactions({
    sakuAccounts,
    sakuCategories,
    sakuPayees,
    sakuTransactions,
    actualBackup,
    filters,
  });

  const assignments = compareAssignments({
    sakuCategories,
    sakuCycles,
    sakuAllocations,
    actualBackup,
    filters,
  });

  const digest = computeCompareDigest(input, transactions, assignments);

  return {
    name: actualBackup.name,
    digest,
    currencyDecimals,
    transactions,
    assignments,
  };
}

export interface CompareApplySelections {
  useActualChanged?: string[]; // sakuId[]
  addFromActual?: string[]; // actualId[]
  linkDuplicate?: Array<{ actualId: string; sakuId: string }>;
  deleteFromSaku?: string[]; // sakuId[]
  useActualAssignments?: Array<{ cycleId: string; categoryId: string; amount: number }>;
}

export function applyActualCompare(
  database: BudgetDatabase,
  input: Buffer,
  expectedDigest: string,
  selections: CompareApplySelections,
  filters?: CompareFilters,
): ActualCompareReport {
  const current = compareWithActual(database, input, filters);
  if (current.digest !== expectedDigest) {
    throw new Error("Budget or backup changed since you compared. Please compare again before applying.");
  }

  const { currencyDecimals } = readSettings(database);
  const actualBackup = parseActualZip(input, currencyDecimals);
  const actualTxById = new Map(actualBackup.transactions.map((t) => [t.id, t]));
  const lockedMap = loadLockedTransactionIds(database);

  const accountByExt = new Map(
    (database.sqlite.prepare("SELECT id, external_id AS ext FROM accounts WHERE external_id IS NOT NULL").all() as Array<{ id: string; ext: string }>)
      .map((r) => [r.ext, r.id]),
  );
  const categoryByExt = new Map(
    (database.sqlite.prepare("SELECT id, external_id AS ext FROM categories WHERE external_id IS NOT NULL").all() as Array<{ id: string; ext: string }>)
      .map((r) => [r.ext, r.id]),
  );
  const payeeByExt = new Map(
    (database.sqlite.prepare("SELECT id, external_id AS ext FROM payees WHERE external_id IS NOT NULL").all() as Array<{ id: string; ext: string }>)
      .map((r) => [r.ext, r.id]),
  );

  const tx = database.sqlite.transaction(() => {
    const now = new Date().toISOString();

    // 1. Changed transactions: use Actual's version
    const updateTxStmt = database.sqlite.prepare(
      `UPDATE transactions
       SET date = ?, amount = ?, category_id = ?, payee_id = ?, notes = ?, status = ?, updated_at = ?
       WHERE id = ?`,
    );
    for (const sakuId of selections.useActualChanged ?? []) {
      if (lockedMap.has(sakuId)) {
        throw new Error(`Transaction ${sakuId} is locked (${lockedMap.get(sakuId)}) and cannot be modified.`);
      }
      const item = current.transactions.changed.find((c) => c.sakuId === sakuId);
      if (!item) continue;
      const act = actualTxById.get(item.actualId);
      if (!act) continue;
      updateTxStmt.run(
        act.date,
        act.amount,
        act.categoryId ? (categoryByExt.get(act.categoryId) ?? null) : null,
        act.payeeId ? (payeeByExt.get(act.payeeId) ?? null) : null,
        act.notes ?? null,
        act.status ?? "uncleared",
        now,
        sakuId,
      );
    }

    // 2. Link duplicates
    const linkStmt = database.sqlite.prepare("UPDATE transactions SET external_id = ?, updated_at = ? WHERE id = ?");
    for (const pair of selections.linkDuplicate ?? []) {
      if (lockedMap.has(pair.sakuId)) {
        throw new Error(`Transaction ${pair.sakuId} is locked (${lockedMap.get(pair.sakuId)}) and cannot be linked.`);
      }
      linkStmt.run(pair.actualId, now, pair.sakuId);
    }

    // 3. Add from Actual
    const insertTxStmt = database.sqlite.prepare(
      `INSERT INTO transactions (
        id, external_id, account_id, category_id, payee_id, date, amount, notes, status, kind,
        is_split_parent, parent_transaction_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const actualId of selections.addFromActual ?? []) {
      const act = actualTxById.get(actualId);
      if (!act || act.parentTransactionId) continue;
      const mappedAccountId = accountByExt.get(act.accountId);
      if (!mappedAccountId) continue;
      const newParentId = randomUUID();
      insertTxStmt.run(
        newParentId,
        act.id,
        mappedAccountId,
        act.categoryId ? (categoryByExt.get(act.categoryId) ?? null) : null,
        act.payeeId ? (payeeByExt.get(act.payeeId) ?? null) : null,
        act.date,
        act.amount,
        act.notes ?? null,
        act.status ?? "uncleared",
        act.kind,
        act.isSplitParent ? 1 : 0,
        null,
        now,
        now,
      );
      if (act.isSplitParent) {
        const children = actualBackup.transactions.filter((c) => c.parentTransactionId === act.id);
        for (const child of children) {
          insertTxStmt.run(
            randomUUID(),
            child.id,
            mappedAccountId,
            child.categoryId ? (categoryByExt.get(child.categoryId) ?? null) : null,
            child.payeeId ? (payeeByExt.get(child.payeeId) ?? null) : null,
            child.date,
            child.amount,
            child.notes ?? null,
            child.status ?? "uncleared",
            child.kind,
            0,
            newParentId,
            now,
            now,
          );
        }
      }
    }

    // 4. Delete from Saku
    const deleteChildrenStmt = database.sqlite.prepare("DELETE FROM transactions WHERE parent_transaction_id = ?");
    const deleteTxStmt = database.sqlite.prepare("DELETE FROM transactions WHERE id = ?");
    for (const sakuId of selections.deleteFromSaku ?? []) {
      if (lockedMap.has(sakuId)) {
        throw new Error(`Transaction ${sakuId} is locked (${lockedMap.get(sakuId)}) and cannot be deleted.`);
      }
      deleteChildrenStmt.run(sakuId);
      deleteTxStmt.run(sakuId);
    }

    // 5. Use Actual's assignment amount
    const upsertAllocStmt = database.sqlite.prepare(
      `INSERT INTO budget_allocations (id, pay_cycle_id, category_id, assigned_amount, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(pay_cycle_id, category_id) DO UPDATE SET assigned_amount = excluded.assigned_amount, updated_at = excluded.updated_at`,
    );
    for (const assign of selections.useActualAssignments ?? []) {
      upsertAllocStmt.run(randomUUID(), assign.cycleId, assign.categoryId, assign.amount, now, now);
    }
  });

  tx();
  return compareWithActual(database, input, filters);
}
