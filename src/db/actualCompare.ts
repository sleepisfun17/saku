import { createHash, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { ensureCycleDates, readSettings, type BudgetDatabase } from "./index";
import { setAllocation } from "./budget";
import { deleteLedgerEntry, saveLedgerEntry } from "./ledger";
import { assertReconciliationsUnaffected } from "./reconciliation";
import {
  accounts,
  actualAllocations,
  budgetAllocations,
  categories,
  payCycles,
  payees,
  transactions,
} from "./schema";
import { parseActualZip, type ActualBackup } from "../domain/actualImporter";
import {
  compareAssignments,
  compareTransactions,
  type AssignmentCompareResult,
  type CompareFilters,
  type CompareSakuAllocation,
  type CompareSakuTransaction,
  type TransactionCompareResult,
} from "../domain/actualCompare";
import { sumMoney } from "../domain/money";
import { userError } from "../i18n/errors";

export interface ActualCompareReport {
  name: string;
  digest: string;
  currencyDecimals: number;
  transactions: TransactionCompareResult;
  assignments: AssignmentCompareResult;
}

type TxRow = typeof transactions.$inferSelect;

function loadLockedTransactions({ sqlite }: BudgetDatabase, ledger: TxRow[]): Map<string, string> {
  const links = new Map<string, Set<string>>();
  for (const { id } of ledger) links.set(id, new Set());
  for (const { id, parentTransactionId, transferTransactionId } of ledger) {
    for (const linkedId of [parentTransactionId, transferTransactionId]) {
      if (linkedId === null) continue;
      links.get(id)?.add(linkedId);
      links.get(linkedId)?.add(id);
    }
  }

  const rows = sqlite
    .prepare(
      `SELECT entry.id AS id, 'reconciled' AS reason FROM transactions entry
         WHERE entry.status = 'reconciled' AND entry.parent_transaction_id IS NULL
           AND EXISTS (
             SELECT 1 FROM account_reconciliations statement
             WHERE statement.account_id = entry.account_id AND statement.statement_date >= entry.date
           )
       UNION ALL SELECT transaction_id AS id, 'planned' AS reason FROM planned_cash_entries WHERE transaction_id IS NOT NULL
       UNION ALL SELECT transaction_id AS id, 'schedule' AS reason FROM recurring_cash_resolutions WHERE transaction_id IS NOT NULL
       UNION ALL SELECT transaction_id AS id, 'statement' AS reason FROM statement_matches
       UNION ALL SELECT transaction_id AS id, 'utang' AS reason FROM utang_records WHERE transaction_id IS NOT NULL
       UNION ALL SELECT transaction_id AS id, 'utang' AS reason FROM utang_payments WHERE transaction_id IS NOT NULL`,
    )
    .all() as Array<{ id: string; reason: string }>;

  const locked = new Map<string, string>();
  for (const row of rows) {
    if (!locked.has(row.id)) locked.set(row.id, row.reason);
  }

  // Propagate lock across split and transfer families so they stay consistent.
  for (const [id, reason] of locked) {
    for (const linkedId of links.get(id) ?? []) {
      if (!locked.has(linkedId)) locked.set(linkedId, reason);
    }
  }
  return locked;
}

function computeCompareDigest(
  input: Buffer,
  transactionsResult: TransactionCompareResult,
  assignmentsResult: AssignmentCompareResult,
): string {
  const hash = createHash("sha256");
  hash.update(input);
  hash.update(
    JSON.stringify({
      changed: transactionsResult.changed.map((c) => [c.sakuId, c.actualId, c.changedFields]),
      onlyInActual: transactionsResult.onlyInActual.map((a) => a.actualId),
      onlyInSaku: transactionsResult.onlyInSaku.map((s) => s.sakuId),
      differentAmounts: assignmentsResult.differentAmounts.map((d) => [d.cycleId, d.categoryId, d.sakuAmount, d.actualAmount]),
    }),
  );
  return hash.digest("hex");
}

function effectiveSakuAllocations({ db }: BudgetDatabase): CompareSakuAllocation[] {
  const merged = new Map<string, CompareSakuAllocation>();
  const keyOf = (cycleId: number, categoryId: string) => `${cycleId}/${categoryId}`;

  for (const row of db.select().from(actualAllocations).all()) {
    const key = keyOf(row.cycleId, row.categoryId);
    const prev = merged.get(key);
    merged.set(key, {
      cycleId: row.cycleId,
      categoryId: row.categoryId,
      amount: sumMoney([prev?.amount ?? 0, row.amount]),
    });
  }

  for (const row of db.select().from(budgetAllocations).all()) {
    const key = keyOf(row.cycleId, row.categoryId);
    merged.set(key, {
      cycleId: row.cycleId,
      categoryId: row.categoryId,
      amount: row.amount,
    });
  }

  return Array.from(merged.values());
}

export function compareWithActual(
  database: BudgetDatabase,
  input: Buffer,
  filters?: CompareFilters,
): ActualCompareReport {
  const { db } = database;
  const { currencyDecimals } = readSettings(database);
  const actualBackup: ActualBackup = parseActualZip(input, currencyDecimals);

  const sakuAccounts = db
    .select({ id: accounts.id, name: accounts.name, externalId: accounts.externalId })
    .from(accounts)
    .orderBy(accounts.sortOrder, accounts.name)
    .all();

  const sakuCategories = db
    .select({ id: categories.id, name: categories.name, externalId: categories.externalId })
    .from(categories)
    .orderBy(categories.sortOrder, categories.name)
    .all();

  const sakuPayees = db
    .select({ id: payees.id, name: payees.name, externalId: payees.externalId })
    .from(payees)
    .orderBy(payees.name)
    .all();

  const ledger = db.select().from(transactions).all();
  const lockedMap = loadLockedTransactions(database, ledger);

  const sakuTransactions: CompareSakuTransaction[] = ledger.map((tx) => ({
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
    transferTransactionId: tx.transferTransactionId,
    isSplitParent: tx.isSplitParent,
    parentTransactionId: tx.parentTransactionId,
    locked: lockedMap.has(tx.id),
    lockReason: lockedMap.get(tx.id) ?? null,
  }));

  const sakuCycles = db
    .select({
      id: payCycles.id,
      nominalMonth: payCycles.nominalMonth,
      startDate: payCycles.startDate,
      endDate: payCycles.endDate,
    })
    .from(payCycles)
    .orderBy(payCycles.startDate)
    .all();

  const sakuAllocations = effectiveSakuAllocations(database);

  const txResult = compareTransactions({
    sakuAccounts,
    sakuCategories,
    sakuPayees,
    sakuTransactions,
    actualBackup,
    filters,
  });

  const assignResult = compareAssignments({
    sakuCategories,
    sakuCycles,
    sakuAllocations,
    actualBackup,
    filters,
  });

  const digest = computeCompareDigest(input, txResult, assignResult);

  return {
    name: actualBackup.name,
    digest,
    currencyDecimals,
    transactions: txResult,
    assignments: assignResult,
  };
}

export interface CompareApplySelections {
  useActualChanged?: string[];
  addFromActual?: string[];
  linkDuplicate?: Array<{ actualId: string; sakuId: string }>;
  deleteFromSaku?: string[];
  useActualAssignments?: Array<{ cycleId: number; categoryId: string }>;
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
    throw userError("errors.compare.stale");
  }

  const { db, sqlite } = database;
  const { currencyDecimals } = readSettings(database);
  const actualBackup = parseActualZip(input, currencyDecimals);
  const actualTxById = new Map(actualBackup.transactions.map((t) => [t.id, t]));
  const actualPayeeById = new Map(actualBackup.payees.map((p) => [p.id, p]));

  const ledger = db.select().from(transactions).all();
  const lockedMap = loadLockedTransactions(database, ledger);
  const existingByExternalId = new Map(
    ledger.filter((t) => t.externalId).map((t) => [t.externalId!, t.id]),
  );

  const accountByExt = new Map(
    db
      .select({ id: accounts.id, externalId: accounts.externalId })
      .from(accounts)
      .all()
      .filter((r) => r.externalId)
      .map((r) => [r.externalId!, r.id]),
  );
  const categoryByExt = new Map(
    db
      .select({ id: categories.id, externalId: categories.externalId })
      .from(categories)
      .all()
      .filter((r) => r.externalId)
      .map((r) => [r.externalId!, r.id]),
  );
  const payeeByExt = new Map(
    db
      .select({ id: payees.id, externalId: payees.externalId })
      .from(payees)
      .all()
      .filter((r) => r.externalId)
      .map((r) => [r.externalId!, r.id]),
  );

  const requireMappedAccount = (extAccountId: string) => {
    const id = accountByExt.get(extAccountId);
    if (!id) throw userError("errors.compare.runImportFirst");
    return id;
  };
  const requireMappedCategory = (extCategoryId: string | null | undefined) => {
    if (!extCategoryId) return null;
    const id = categoryByExt.get(extCategoryId);
    if (!id) throw userError("errors.compare.runImportFirst");
    return id;
  };
  const requireMappedPayee = (extPayeeId: string | null | undefined) => {
    if (!extPayeeId) return null;
    const id = payeeByExt.get(extPayeeId);
    if (!id) throw userError("errors.compare.runImportFirst");
    return id;
  };

  sqlite
    .transaction(() => {
      // 1. Changed transactions: use Actual's version via saveLedgerEntry
      for (const sakuId of selections.useActualChanged ?? []) {
        if (lockedMap.has(sakuId)) throw userError("errors.compare.locked");
        const item = current.transactions.changed.find((c) => c.sakuId === sakuId);
        if (!item) continue;
        const act = actualTxById.get(item.actualId);
        if (!act) continue;

        const mappedAccountId = requireMappedAccount(act.accountId);
        const status = act.status ?? "uncleared";

        if (act.kind === "transfer" && act.transferTransactionId) {
          const counterpart = actualTxById.get(act.transferTransactionId);
          if (!counterpart) throw userError("errors.compare.runImportFirst");
          const targetAccountId = requireMappedAccount(counterpart.accountId);
          saveLedgerEntry(database, {
            id: sakuId,
            accountId: mappedAccountId,
            date: act.date,
            amount: act.amount,
            // Only the side in the budget has a category, and saving either side writes both.
            categoryId: requireMappedCategory(act.categoryId ?? counterpart.categoryId),
            notes: act.notes ?? "",
            status,
            transferAccountId: targetAccountId,
          });
          continue;
        }

        if (act.isSplitParent) {
          const actChildren = actualBackup.transactions.filter((c) => c.parentTransactionId === act.id);
          const payeeName = act.payeeId ? (actualPayeeById.get(act.payeeId)?.name ?? undefined) : undefined;
          saveLedgerEntry(database, {
            id: sakuId,
            accountId: mappedAccountId,
            date: act.date,
            amount: act.amount,
            payeeName,
            notes: act.notes ?? "",
            status,
            splits: actChildren.map((c) => ({
              amount: c.amount,
              categoryId: requireMappedCategory(c.categoryId),
              notes: c.notes ?? "",
            })),
          });
          continue;
        }

        const payeeName = act.payeeId ? (actualPayeeById.get(act.payeeId)?.name ?? undefined) : undefined;
        saveLedgerEntry(database, {
          id: sakuId,
          accountId: mappedAccountId,
          date: act.date,
          amount: act.amount,
          payeeName,
          categoryId: requireMappedCategory(act.categoryId),
          notes: act.notes ?? "",
          status,
        });
      }

      // 2. Link duplicates
      for (const pair of selections.linkDuplicate ?? []) {
        if (lockedMap.has(pair.sakuId)) throw userError("errors.compare.locked");
        db.update(transactions)
          .set({ externalId: pair.actualId })
          .where(eq(transactions.id, pair.sakuId))
          .run();
      }

      // 3. Add from Actual (keeping splits and transfer pairs together)
      const toAddIds = new Set<string>();
      for (const actualId of selections.addFromActual ?? []) {
        if (existingByExternalId.has(actualId)) continue;
        const act = actualTxById.get(actualId);
        if (!act || act.parentTransactionId) continue;
        toAddIds.add(act.id);
        if (act.isSplitParent) {
          for (const child of actualBackup.transactions) {
            if (child.parentTransactionId === act.id && !existingByExternalId.has(child.id)) {
              toAddIds.add(child.id);
            }
          }
        }
        if (act.transferTransactionId && !existingByExternalId.has(act.transferTransactionId)) {
          const other = actualTxById.get(act.transferTransactionId);
          if (other) toAddIds.add(other.id);
        }
      }

      if (toAddIds.size > 0) {
        const rowsToAdd = actualBackup.transactions
          .filter((t) => toAddIds.has(t.id))
          .sort((a, b) => Number(Boolean(a.parentTransactionId)) - Number(Boolean(b.parentTransactionId)));

        const idMap = new Map<string, string>(existingByExternalId);
        for (const row of rowsToAdd) {
          if (!idMap.has(row.id)) idMap.set(row.id, randomUUID());
        }

        const reconciledChecks = rowsToAdd
          .filter((r) => !r.parentTransactionId && r.status === "reconciled")
          .map((r) => ({
            accountId: requireMappedAccount(r.accountId),
            date: r.date,
            status: "reconciled" as const,
          }));
        if (reconciledChecks.length > 0) {
          assertReconciliationsUnaffected(database, reconciledChecks);
        }

        for (const row of rowsToAdd) {
          ensureCycleDates(database, row.date);
          db.insert(transactions)
            .values({
              id: idMap.get(row.id)!,
              externalId: row.id,
              accountId: requireMappedAccount(row.accountId),
              categoryId: requireMappedCategory(row.categoryId),
              payeeId: requireMappedPayee(row.payeeId),
              date: row.date,
              amount: row.amount,
              notes: row.notes ?? "",
              status: row.status ?? "uncleared",
              kind: row.kind ?? "regular",
              isSplitParent: Boolean(row.isSplitParent),
              parentTransactionId: row.parentTransactionId ? (idMap.get(row.parentTransactionId) ?? null) : null,
              transferTransactionId: null,
            })
            .run();
        }

        for (const row of rowsToAdd) {
          if (!row.transferTransactionId) continue;
          const id = idMap.get(row.id)!;
          const target = idMap.get(row.transferTransactionId);
          if (!target) continue;
          db.update(transactions).set({ transferTransactionId: target }).where(eq(transactions.id, id)).run();
          const other = db.select().from(transactions).where(eq(transactions.id, target)).get();
          if (other?.kind === "transfer" && !other.transferTransactionId) {
            db.update(transactions).set({ transferTransactionId: id }).where(eq(transactions.id, target)).run();
          }
        }
      }

      // 4. Delete from Saku via deleteLedgerEntry
      for (const sakuId of selections.deleteFromSaku ?? []) {
        if (lockedMap.has(sakuId)) throw userError("errors.compare.locked");
        const stillExists = db.select({ id: transactions.id }).from(transactions).where(eq(transactions.id, sakuId)).get();
        if (stillExists) {
          deleteLedgerEntry(database, sakuId);
        }
      }

      // 5. Assignments: look up server-computed Actual amount and save via setAllocation
      for (const assign of selections.useActualAssignments ?? []) {
        const match = current.assignments.differentAmounts.find(
          (d) => d.cycleId === assign.cycleId && d.categoryId === assign.categoryId,
        );
        if (!match) continue;
        setAllocation(database, assign.cycleId, assign.categoryId, match.actualAmount);
      }
    })
    .immediate();

  return compareWithActual(database, input, filters);
}
