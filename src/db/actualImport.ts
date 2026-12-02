import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { parseActualZip, type ActualBackup } from "../domain/actualImporter";
import { cycleForDate, shiftMonth } from "../domain/cycleEngine";
import { ensureCycleMonths, readSettings, type BudgetDatabase } from ".";
import { assertReconciliationsUnaffected } from "./reconciliation";
import { accounts, actualAllocationReferences, actualAllocations, categories, categoryGroups, categoryRules, payCycles, payees, transactions } from "./schema";

function inventory({ db }: BudgetDatabase) {
  const envelopeAllocations = db.select({ externalId: actualAllocations.externalId, sourceCarryover: actualAllocations.sourceCarryover })
    .from(actualAllocations).all();
  return {
    accounts: db.select({ id: accounts.id, externalId: accounts.externalId }).from(accounts).where(isNotNull(accounts.externalId)).all(),
    categoryGroups: db.select({ id: categoryGroups.id, externalId: categoryGroups.externalId }).from(categoryGroups).where(isNotNull(categoryGroups.externalId)).all(),
    categories: db.select({ id: categories.id, externalId: categories.externalId, rolloverThrough: payCycles.nominalMonth })
      .from(categories).leftJoin(payCycles, eq(categories.actualRolloverThroughCycleId, payCycles.id))
      .where(isNotNull(categories.externalId)).all(),
    payees: db.select({ id: payees.id, externalId: payees.externalId }).from(payees).where(isNotNull(payees.externalId)).all(),
    transactions: db.select({ id: transactions.id, externalId: transactions.externalId }).from(transactions).where(isNotNull(transactions.externalId)).all(),
    allocations: [
      ...envelopeAllocations,
      ...db.select({ externalId: actualAllocationReferences.externalId }).from(actualAllocationReferences).all(),
    ],
    envelopeAllocations,
  };
}

function rolloverChanges(backup: ActualBackup, existing: ReturnType<typeof inventory>) {
  const through = backup.rolloverThrough;
  const knownThrough = new Map(existing.categories.map(({ externalId, rolloverThrough }) => [externalId, rolloverThrough]));
  const extendCoverage = through ? backup.categories.filter(({ id, isIncome }) => !isIncome && (knownThrough.get(id) ?? "") < through) : [];
  const unknownFlags = new Set(existing.envelopeAllocations.filter(({ sourceCarryover }) => sourceCarryover === null)
    .map(({ externalId }) => externalId));
  const backfill = backup.allocations.filter((row) => row.kind === "envelope")
    .filter(({ externalId, sourceCarryover }) => sourceCarryover !== null && unknownFlags.has(externalId));
  return { through, extendCoverage, backfill, count: extendCoverage.length + backfill.length };
}

function counts(backup: ActualBackup, existing: ReturnType<typeof inventory>) {
  const entries = ["accounts", "categoryGroups", "categories", "payees", "transactions", "allocations"] as const;
  return Object.fromEntries(entries.map((key) => {
    const imported = new Set(existing[key].map(({ externalId }) => externalId));
    const total = backup[key].length;
    return [key, { total, new: backup[key].filter(({ externalId }) => !imported.has(externalId ?? null)).length }];
  })) as Record<(typeof entries)[number], { total: number; new: number }>;
}

export function previewActualImport(database: BudgetDatabase, input: Buffer) {
  const { currencyDecimals, currencySymbol } = readSettings(database);
  const backup = parseActualZip(input, currencyDecimals);
  const existing = inventory(database);
  const knownAllocations = new Set(existing.allocations.map(({ externalId }) => externalId));
  const allocationReferences = { income: 0, missingCategory: 0 };
  for (const row of backup.allocations) {
    if (knownAllocations.has(row.externalId)) continue;
    if (row.kind === "income") allocationReferences.income++;
    if (row.kind === "missing_category") allocationReferences.missingCategory++;
  }
  return {
    name: backup.name, counts: counts(backup, existing), currencyDecimals, currencySymbol,
    roundedAmounts: backup.roundedAmounts, allocationReferences, unbalancedSplits: backup.unbalancedSplits,
    rolloverUpdates: rolloverChanges(backup, existing).count,
  };
}

export function importedAllocationReferences({ db }: BudgetDatabase) {
  return db.select({ allocation: actualAllocationReferences, cycle: payCycles, categoryName: categories.name })
    .from(actualAllocationReferences)
    .innerJoin(payCycles, eq(payCycles.id, actualAllocationReferences.cycleId))
    .leftJoin(categories, eq(categories.id, actualAllocationReferences.categoryId))
    .orderBy(desc(payCycles.startDate), actualAllocationReferences.externalId).all();
}

type ImportedRow = { id: string; externalId: string | null };
type ExternalEntity = { id: string; externalId?: string | null };

function importedIds(rows: ImportedRow[]) {
  const existing = new Map(rows.map((row) => [row.externalId, row.id]));
  return {
    has: (row: ExternalEntity) => existing.has(row.externalId ?? row.id),
    get: (externalId: string) => existing.get(externalId) ?? `actual:${externalId}`,
    reference: (externalId?: string | null) => externalId ? existing.get(externalId) ?? `actual:${externalId}` : null,
  };
}

export function commitActualImport(database: BudgetDatabase, input: Buffer, previewDecimals?: number) {
  const { db, sqlite } = database;
  const { currencyDecimals } = readSettings(database);
  if (previewDecimals !== undefined && previewDecimals !== currencyDecimals) {
    throw new RangeError("Currency precision changed. Preview the backup again before importing.");
  }
  const backup = parseActualZip(input, currencyDecimals);
  return sqlite.transaction(() => {
    const settings = readSettings(database);
    if (settings.currencyDecimals !== currencyDecimals) throw new RangeError("Currency precision changed. Preview the backup again before importing.");
    const existing = inventory(database);
    const importedAccounts = importedIds(existing.accounts);
    const importedGroups = importedIds(existing.categoryGroups);
    const importedCategories = importedIds(existing.categories);
    const importedPayees = importedIds(existing.payees);
    const importedTransactions = importedIds(existing.transactions);
    const rollover = rolloverChanges(backup, existing);

    for (const row of backup.accounts.filter((row) => !importedAccounts.has(row))) {
      db.insert(accounts).values({ ...row, id: importedAccounts.get(row.id) }).run();
    }
    for (const row of backup.categoryGroups.filter((row) => !importedGroups.has(row))) {
      db.insert(categoryGroups).values({ ...row, id: importedGroups.get(row.id) }).run();
    }
    for (const row of backup.categories.filter((row) => !importedCategories.has(row))) {
      const categoryId = importedCategories.get(row.id);
      db.insert(categories).values({ ...row, id: categoryId, groupId: importedGroups.get(row.groupId) }).run();
      if (!row.isIncome) db.insert(categoryRules).values({ categoryId }).run();
    }
    for (const row of backup.payees.filter((row) => !importedPayees.has(row))) {
      db.insert(payees).values({ ...row, id: importedPayees.get(row.id),
        transferAccountId: importedAccounts.reference(row.transferAccountId) }).run();
    }

    const newTransactions = backup.transactions.filter((row) => !importedTransactions.has(row));
    assertReconciliationsUnaffected(database, newTransactions.filter((row) => !row.parentTransactionId && row.status === "reconciled")
      .map(({ accountId, date }) => ({ accountId: importedAccounts.get(accountId), date, status: "reconciled" })));
    newTransactions.sort((a, b) => Number(Boolean(a.parentTransactionId)) - Number(Boolean(b.parentTransactionId)));
    for (const row of newTransactions) {
      db.insert(transactions).values({ ...row, id: importedTransactions.get(row.id),
        accountId: importedAccounts.get(row.accountId), categoryId: importedCategories.reference(row.categoryId),
        payeeId: importedPayees.reference(row.payeeId), parentTransactionId: importedTransactions.reference(row.parentTransactionId),
        transferTransactionId: null }).run();
    }
    for (const row of newTransactions) {
      if (!row.transferTransactionId) continue;
      const id = importedTransactions.get(row.id);
      const target = importedTransactions.get(row.transferTransactionId);
      db.update(transactions).set({ transferTransactionId: target }).where(eq(transactions.id, id)).run();
      if (importedTransactions.has({ id: row.transferTransactionId })) {
        const other = db.select().from(transactions).where(eq(transactions.id, target)).get();
        if (other?.kind === "transfer" && !other.transferTransactionId) {
          db.update(transactions).set({ transferTransactionId: id }).where(eq(transactions.id, target)).run();
        }
      }
    }

    const knownAllocations = new Set(existing.allocations.map(({ externalId }) => externalId));
    const newAllocations = backup.allocations.filter(({ externalId }) => !knownAllocations.has(externalId));
    const ledgerDates = newTransactions.map(({ date }) => date).sort();
    const months = [
      ...newAllocations.map(({ nominalMonth }) => nominalMonth),
      ...newTransactions.map(({ date }) => cycleForDate(date, settings).nominalMonth),
      ...(rollover.through && rollover.extendCoverage.length ? [rollover.through] : []),
    ].sort();
    if (months.length) {
      const ledgerRange = ledgerDates.length ? { firstDate: ledgerDates[0], lastDate: ledgerDates.at(-1)! } : undefined;
      const byMonth = ensureCycleMonths(database, months[0], shiftMonth(months.at(-1)!, 1), ledgerRange);
      if (rollover.through) {
        for (const { id } of rollover.extendCoverage) {
          db.update(categories).set({ actualRolloverThroughCycleId: byMonth.get(rollover.through)!.id })
            .where(eq(categories.id, importedCategories.get(id))).run();
        }
      }
      for (const row of newAllocations) {
        const cycle = byMonth.get(row.nominalMonth);
        if (!cycle) throw new Error(`Missing pay cycle for imported month ${row.nominalMonth}.`);
        if (row.kind === "envelope") {
          db.insert(actualAllocations).values({ externalId: row.externalId, cycleId: cycle.id,
            categoryId: importedCategories.get(row.categoryId), amount: row.amount, sourceCarryover: row.sourceCarryover }).run();
        } else {
          db.insert(actualAllocationReferences).values({
            externalId: row.externalId, cycleId: cycle.id, categoryId: importedCategories.reference(row.categoryId),
            sourceAmount: row.sourceAmount, sourceCarryover: row.sourceCarryover, sourceCategoryId: row.sourceCategoryId,
            sourceCategoryName: row.sourceCategoryName, reason: row.kind,
          }).run();
        }
      }
    }
    for (const { externalId, sourceCarryover } of rollover.backfill) {
      db.update(actualAllocations).set({ sourceCarryover })
        .where(and(eq(actualAllocations.externalId, externalId), isNull(actualAllocations.sourceCarryover))).run();
    }
    return { name: backup.name, counts: counts(backup, existing), roundedAmounts: backup.roundedAmounts,
      unbalancedSplits: backup.unbalancedSplits, rolloverUpdates: rollover.count };
  }).immediate();
}
