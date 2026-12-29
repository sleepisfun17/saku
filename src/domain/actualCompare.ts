import type { ActualBackup } from "./actualImporter";
import { isActualExternalId } from "./externalId";

type ActualTransaction = ActualBackup["transactions"][number];

export interface CompareAccountInput {
  id: string;
  name: string;
  externalId: string | null;
}

export interface CompareCategoryInput {
  id: string;
  name: string;
  externalId: string | null;
}

export interface ComparePayeeInput {
  id: string;
  name: string;
  externalId: string | null;
}

export interface CompareSakuTransaction {
  id: string;
  externalId: string | null;
  accountId: string;
  categoryId: string | null;
  payeeId: string | null;
  date: string;
  amount: number;
  notes: string | null;
  cleared: boolean;
  kind: string;
  transferTransactionId: string | null;
  isSplitParent: boolean;
  parentTransactionId: string | null;
  locked: boolean;
  lockReason: string | null;
}

export interface CompareFilters {
  accountId?: string;
  fromDate?: string;
  toDate?: string;
}

export type ChangedField = "date" | "amount" | "category" | "payee" | "notes" | "cleared" | "splits";

export interface ChangedTransactionItem {
  key: string;
  sakuId: string;
  actualId: string;
  accountId: string;
  accountName: string;
  date: string;
  locked: boolean;
  lockReason: string | null;
  changedFields: ChangedField[];
  saku: {
    date: string;
    amount: number;
    categoryName: string | null;
    payeeName: string | null;
    notes: string;
    cleared: boolean;
    splitCount: number;
  };
  actual: {
    date: string;
    amount: number;
    categoryName: string | null;
    payeeName: string | null;
    notes: string;
    cleared: boolean;
    splitCount: number;
  };
}

export interface PossibleDuplicate {
  sakuTransactionId: string;
  date: string;
  amount: number;
  payeeName: string | null;
  notes: string;
}

export interface OnlyInActualItem {
  key: string;
  actualId: string;
  accountId: string | null;
  accountName: string;
  date: string;
  amount: number;
  categoryName: string | null;
  payeeName: string | null;
  notes: string;
  cleared: boolean;
  isSplitParent: boolean;
  splitCount: number;
  isTransfer: boolean;
  possibleDuplicates: PossibleDuplicate[];
}

export interface OnlyInSakuItem {
  key: string;
  sakuId: string;
  accountId: string;
  accountName: string;
  date: string;
  amount: number;
  categoryName: string | null;
  payeeName: string | null;
  notes: string;
  cleared: boolean;
  isSplitParent: boolean;
  splitCount: number;
  isTransfer: boolean;
  deletedInActual: boolean;
  locked: boolean;
  lockReason: string | null;
}

export interface AccountCompareSummary {
  accountId: string;
  accountName: string;
  sakuBalance: number;
  actualBalance: number;
  differenceCount: number;
}

export interface TransactionCompareResult {
  accounts: AccountCompareSummary[];
  changed: ChangedTransactionItem[];
  onlyInActual: OnlyInActualItem[];
  onlyInSaku: OnlyInSakuItem[];
}

function normNotes(notes: string | null | undefined): string {
  return (notes ?? "").trim();
}

function daysBetween(dateA: string, dateB: string): number {
  const a = Date.parse(`${dateA}T00:00:00Z`);
  const b = Date.parse(`${dateB}T00:00:00Z`);
  return Math.round(Math.abs(a - b) / 86_400_000);
}

function inDateRange(date: string, fromDate?: string, toDate?: string): boolean {
  if (fromDate && date < fromDate) return false;
  if (toDate && date > toDate) return false;
  return true;
}

export function compareTransactions(params: {
  sakuAccounts: CompareAccountInput[];
  sakuCategories: CompareCategoryInput[];
  sakuPayees: ComparePayeeInput[];
  sakuTransactions: CompareSakuTransaction[];
  actualBackup: ActualBackup;
  filters?: CompareFilters;
}): TransactionCompareResult {
  const { sakuAccounts, sakuCategories, sakuPayees, sakuTransactions, actualBackup, filters } = params;

  const sakuAccountById = new Map(sakuAccounts.map((a) => [a.id, a]));
  const sakuAccountByExt = new Map(sakuAccounts.filter((a) => a.externalId).map((a) => [a.externalId!, a]));
  const actualAccountById = new Map(actualBackup.accounts.map((a) => [a.id, a]));

  const sakuCategoryById = new Map(sakuCategories.map((c) => [c.id, c]));
  const sakuCategoryByExt = new Map(sakuCategories.filter((c) => c.externalId).map((c) => [c.externalId!, c]));
  const actualCategoryById = new Map(actualBackup.categories.map((c) => [c.id, c]));

  const sakuPayeeById = new Map(sakuPayees.map((p) => [p.id, p]));
  const sakuPayeeByExt = new Map(sakuPayees.filter((p) => p.externalId).map((p) => [p.externalId!, p]));
  const actualPayeeById = new Map(actualBackup.payees.map((p) => [p.id, p]));
  const transferAccounts = {
    saku: new Map(sakuTransactions.map((tx) => [tx.id, tx.accountId])),
    actual: new Map(actualBackup.transactions.map((tx) => [tx.id, tx.accountId])),
  };

  // Group split children
  const sakuChildrenByParent = new Map<string, CompareSakuTransaction[]>();
  for (const tx of sakuTransactions) {
    if (tx.parentTransactionId) {
      const list = sakuChildrenByParent.get(tx.parentTransactionId) ?? [];
      list.push(tx);
      sakuChildrenByParent.set(tx.parentTransactionId, list);
    }
  }

  const actualChildrenByParent = new Map<string, ActualTransaction[]>();
  for (const tx of actualBackup.transactions) {
    if (tx.parentTransactionId) {
      const list = actualChildrenByParent.get(tx.parentTransactionId) ?? [];
      list.push(tx);
      actualChildrenByParent.set(tx.parentTransactionId, list);
    }
  }

  const sakuTopLevel = sakuTransactions.filter((tx) => !tx.parentTransactionId);
  const actualTopLevel = actualBackup.transactions.filter((tx) => !tx.parentTransactionId);

  const sakuByExtId = new Map<string, CompareSakuTransaction>();
  for (const tx of sakuTopLevel) {
    if (tx.externalId) sakuByExtId.set(tx.externalId, tx);
  }
  const actualById = new Map<string, ActualTransaction>(actualTopLevel.map((tx) => [tx.id, tx]));

  const changed: ChangedTransactionItem[] = [];
  const onlyInActual: OnlyInActualItem[] = [];
  const onlyInSaku: OnlyInSakuItem[] = [];
  const diffCountByAccount = new Map<string, number>();

  const bumpDiff = (accountId: string | null) => {
    if (!accountId) return;
    diffCountByAccount.set(accountId, (diffCountByAccount.get(accountId) ?? 0) + 1);
  };

  // Unlinked Saku transactions for duplicate detection
  const unlinkedSaku = sakuTopLevel.filter((tx) => !tx.externalId);

  for (const actualTx of actualTopLevel) {
    const mappedAccount = sakuAccountByExt.get(actualTx.accountId) ?? null;
    const mappedAccountId = mappedAccount?.id ?? null;

    if (filters?.accountId && mappedAccountId !== filters.accountId) continue;

    const sakuTx = sakuByExtId.get(actualTx.id);
    if (!sakuTx) {
      if (!inDateRange(actualTx.date, filters?.fromDate, filters?.toDate)) continue;
      const duplicates: PossibleDuplicate[] = mappedAccountId
        ? unlinkedSaku
            .filter(
              (cand) =>
                cand.accountId === mappedAccountId &&
                cand.amount === actualTx.amount &&
                daysBetween(cand.date, actualTx.date) <= 3,
            )
            .map((cand) => ({
              sakuTransactionId: cand.id,
              date: cand.date,
              amount: cand.amount,
              payeeName: cand.payeeId ? (sakuPayeeById.get(cand.payeeId)?.name ?? null) : null,
              notes: normNotes(cand.notes),
            }))
        : [];

      const actualChildren = actualChildrenByParent.get(actualTx.id) ?? [];
      onlyInActual.push({
        key: `actual:${actualTx.id}`,
        actualId: actualTx.id,
        accountId: mappedAccountId,
        accountName: mappedAccount?.name ?? actualAccountById.get(actualTx.accountId)?.name ?? "Unknown account",
        date: actualTx.date,
        amount: actualTx.amount,
        categoryName: actualTx.categoryId ? (actualCategoryById.get(actualTx.categoryId)?.name ?? null) : null,
        payeeName: actualTx.payeeId ? (actualPayeeById.get(actualTx.payeeId)?.name ?? null) : null,
        notes: normNotes(actualTx.notes),
        cleared: actualTx.status === "cleared" || actualTx.status === "reconciled",
        isSplitParent: Boolean(actualTx.isSplitParent),
        splitCount: actualChildren.length,
        isTransfer: actualTx.kind === "transfer",
        possibleDuplicates: duplicates,
      });
      bumpDiff(mappedAccountId);
      continue;
    }

    // Both exist: check date range (include if either side falls in range)
    const inRange =
      inDateRange(sakuTx.date, filters?.fromDate, filters?.toDate) ||
      inDateRange(actualTx.date, filters?.fromDate, filters?.toDate);
    if (!inRange) continue;

    const mappedCategoryId = actualTx.categoryId ? (sakuCategoryByExt.get(actualTx.categoryId)?.id ?? null) : null;
    const mappedPayeeId = actualTx.payeeId ? (sakuPayeeByExt.get(actualTx.payeeId)?.id ?? null) : null;

    const changedFields: ChangedField[] = [];
    if (sakuTx.date !== actualTx.date) changedFields.push("date");
    if (sakuTx.amount !== actualTx.amount) changedFields.push("amount");
    if ((sakuTx.categoryId ?? null) !== mappedCategoryId) changedFields.push("category");
    // Saku names a transfer by its other account. Only Actual stores a payee for one.
    const sakuOther = sakuTx.kind === "transfer" ? transferAccounts.saku.get(sakuTx.transferTransactionId ?? "") : undefined;
    const actualOther = actualTx.kind === "transfer" ? transferAccounts.actual.get(actualTx.transferTransactionId ?? "") : undefined;
    const samePayee = sakuOther && actualOther
      ? sakuOther === sakuAccountByExt.get(actualOther)?.id
      : (sakuTx.payeeId ?? null) === mappedPayeeId;
    if (!samePayee) changedFields.push("payee");
    if (normNotes(sakuTx.notes) !== normNotes(actualTx.notes)) changedFields.push("notes");
    const actualCleared = actualTx.status === "cleared" || actualTx.status === "reconciled";
    if (sakuTx.cleared !== actualCleared) changedFields.push("cleared");

    const sakuChildren = sakuChildrenByParent.get(sakuTx.id) ?? [];
    const actualChildren = actualChildrenByParent.get(actualTx.id) ?? [];
    if (sakuChildren.length !== actualChildren.length) {
      changedFields.push("splits");
    } else if (actualChildren.length > 0) {
      const sakuChildByExt = new Map(sakuChildren.filter((c) => c.externalId).map((c) => [c.externalId!, c]));
      const splitsDiffer = actualChildren.some((ac) => {
        const sc = sakuChildByExt.get(ac.id);
        if (!sc) return true;
        const acCatId = ac.categoryId ? (sakuCategoryByExt.get(ac.categoryId)?.id ?? null) : null;
        return sc.amount !== ac.amount || (sc.categoryId ?? null) !== acCatId || normNotes(sc.notes) !== normNotes(ac.notes);
      });
      if (splitsDiffer) changedFields.push("splits");
    }

    if (changedFields.length > 0) {
      changed.push({
        key: `changed:${sakuTx.id}`,
        sakuId: sakuTx.id,
        actualId: actualTx.id,
        accountId: sakuTx.accountId,
        accountName: sakuAccountById.get(sakuTx.accountId)?.name ?? "Unknown account",
        date: actualTx.date,
        locked: sakuTx.locked,
        lockReason: sakuTx.lockReason,
        changedFields,
        saku: {
          date: sakuTx.date,
          amount: sakuTx.amount,
          categoryName: sakuTx.categoryId ? (sakuCategoryById.get(sakuTx.categoryId)?.name ?? null) : null,
          payeeName: sakuTx.payeeId ? (sakuPayeeById.get(sakuTx.payeeId)?.name ?? null) : null,
          notes: normNotes(sakuTx.notes),
          cleared: sakuTx.cleared,
          splitCount: sakuChildren.length,
        },
        actual: {
          date: actualTx.date,
          amount: actualTx.amount,
          categoryName: actualTx.categoryId ? (actualCategoryById.get(actualTx.categoryId)?.name ?? null) : null,
          payeeName: actualTx.payeeId ? (actualPayeeById.get(actualTx.payeeId)?.name ?? null) : null,
          notes: normNotes(actualTx.notes),
          cleared: actualCleared,
          splitCount: actualChildren.length,
        },
      });
      bumpDiff(sakuTx.accountId);
    }
  }

  for (const sakuTx of sakuTopLevel) {
    if (filters?.accountId && sakuTx.accountId !== filters.accountId) continue;
    if (sakuTx.externalId && actualById.has(sakuTx.externalId)) continue;
    if (!inDateRange(sakuTx.date, filters?.fromDate, filters?.toDate)) continue;

    const sakuChildren = sakuChildrenByParent.get(sakuTx.id) ?? [];
    onlyInSaku.push({
      key: `saku:${sakuTx.id}`,
      sakuId: sakuTx.id,
      accountId: sakuTx.accountId,
      accountName: sakuAccountById.get(sakuTx.accountId)?.name ?? "Unknown account",
      date: sakuTx.date,
      amount: sakuTx.amount,
      categoryName: sakuTx.categoryId ? (sakuCategoryById.get(sakuTx.categoryId)?.name ?? null) : null,
      payeeName: sakuTx.payeeId ? (sakuPayeeById.get(sakuTx.payeeId)?.name ?? null) : null,
      notes: normNotes(sakuTx.notes),
      cleared: sakuTx.cleared,
      isSplitParent: sakuTx.isSplitParent,
      splitCount: sakuChildren.length,
      isTransfer: sakuTx.kind === "transfer",
      deletedInActual: isActualExternalId(sakuTx.externalId),
      locked: sakuTx.locked,
      lockReason: sakuTx.lockReason,
    });
    bumpDiff(sakuTx.accountId);
  }

  // Account summary (overall balances, differenceCount within filters)
  const sakuBalanceByAccount = new Map<string, number>();
  for (const tx of sakuTopLevel) {
    sakuBalanceByAccount.set(tx.accountId, (sakuBalanceByAccount.get(tx.accountId) ?? 0) + tx.amount);
  }
  const actualBalanceBySakuAccount = new Map<string, number>();
  for (const tx of actualTopLevel) {
    const mapped = sakuAccountByExt.get(tx.accountId);
    if (!mapped) continue;
    actualBalanceBySakuAccount.set(mapped.id, (actualBalanceBySakuAccount.get(mapped.id) ?? 0) + tx.amount);
  }

  const accounts: AccountCompareSummary[] = sakuAccounts
    .filter((a) => !filters?.accountId || a.id === filters.accountId)
    .map((a) => ({
      accountId: a.id,
      accountName: a.name,
      sakuBalance: sakuBalanceByAccount.get(a.id) ?? 0,
      actualBalance: actualBalanceBySakuAccount.get(a.id) ?? 0,
      differenceCount: diffCountByAccount.get(a.id) ?? 0,
    }));

  changed.sort((a, b) => b.date.localeCompare(a.date));
  onlyInActual.sort((a, b) => b.date.localeCompare(a.date));
  onlyInSaku.sort((a, b) => b.date.localeCompare(a.date));

  return { accounts, changed, onlyInActual, onlyInSaku };
}

export interface CompareCycleInput {
  id: number;
  nominalMonth: string;
  startDate: string;
  endDate: string;
}

export interface CompareSakuAllocation {
  cycleId: number;
  categoryId: string;
  amount: number;
}

export interface MonthlyAssignmentTotal {
  nominalMonth: string;
  cycleId: number | null;
  cycleStartDate: string | null;
  cycleEndDate: string | null;
  actualTotal: number;
  sakuTotal: number;
  difference: number;
}

export interface DifferentAssignmentItem {
  key: string;
  nominalMonth: string;
  cycleId: number;
  cycleStartDate: string;
  cycleEndDate: string;
  categoryId: string;
  categoryName: string;
  actualAmount: number;
  sakuAmount: number;
  difference: number;
}

export interface MissingEnvelopeAssignmentItem {
  key: string;
  nominalMonth: string;
  actualCategoryId: string;
  categoryName: string;
  actualAmount: number;
}

export interface AssignmentCompareResult {
  monthlyTotals: MonthlyAssignmentTotal[];
  differentAmounts: DifferentAssignmentItem[];
  missingInSaku: MissingEnvelopeAssignmentItem[];
}

export function compareAssignments(params: {
  sakuCategories: CompareCategoryInput[];
  sakuCycles: CompareCycleInput[];
  sakuAllocations: CompareSakuAllocation[];
  actualBackup: ActualBackup;
  filters?: Pick<CompareFilters, "fromDate" | "toDate">;
}): AssignmentCompareResult {
  const { sakuCategories, sakuCycles, sakuAllocations, actualBackup, filters } = params;

  const sakuCategoryById = new Map(sakuCategories.map((c) => [c.id, c]));
  const sakuCategoryByExt = new Map(sakuCategories.filter((c) => c.externalId).map((c) => [c.externalId!, c]));
  const actualCategoryById = new Map(actualBackup.categories.map((c) => [c.id, c]));

  const cycleByMonth = new Map<string, CompareCycleInput>();
  for (const cycle of sakuCycles) {
    if (!cycleByMonth.has(cycle.nominalMonth)) cycleByMonth.set(cycle.nominalMonth, cycle);
  }

  const fromMonth = filters?.fromDate?.slice(0, 7);
  const toMonth = filters?.toDate?.slice(0, 7);
  const inMonthRange = (month: string) => {
    if (fromMonth && month < fromMonth) return false;
    if (toMonth && month > toMonth) return false;
    return true;
  };

  // Index Saku allocations by `${cycleId}:${categoryId}`
  const sakuAllocMap = new Map<string, number>();
  for (const alloc of sakuAllocations) {
    sakuAllocMap.set(`${alloc.cycleId}:${alloc.categoryId}`, alloc.amount);
  }

  // Index Actual envelope allocations by `${nominalMonth}:${sakuCategoryId}`
  const actualAllocByMonthCat = new Map<string, number>();
  const actualTotalByMonth = new Map<string, number>();
  const missingInSaku: MissingEnvelopeAssignmentItem[] = [];
  const monthsSet = new Set<string>();

  for (const alloc of actualBackup.allocations) {
    if (alloc.kind !== "envelope") continue;
    if (!inMonthRange(alloc.nominalMonth)) continue;
    monthsSet.add(alloc.nominalMonth);
    actualTotalByMonth.set(alloc.nominalMonth, (actualTotalByMonth.get(alloc.nominalMonth) ?? 0) + alloc.amount);

    const sakuCat = sakuCategoryByExt.get(alloc.categoryId);
    if (!sakuCat) {
      if (alloc.amount !== 0) {
        missingInSaku.push({
          key: `missing:${alloc.nominalMonth}:${alloc.categoryId}`,
          nominalMonth: alloc.nominalMonth,
          actualCategoryId: alloc.categoryId,
          categoryName: actualCategoryById.get(alloc.categoryId)?.name ?? alloc.categoryId,
          actualAmount: alloc.amount,
        });
      }
      continue;
    }
    const key = `${alloc.nominalMonth}:${sakuCat.id}`;
    actualAllocByMonthCat.set(key, (actualAllocByMonthCat.get(key) ?? 0) + alloc.amount);
  }

  for (const cycle of sakuCycles) {
    if (inMonthRange(cycle.nominalMonth)) monthsSet.add(cycle.nominalMonth);
  }

  const months = Array.from(monthsSet).sort((a, b) => b.localeCompare(a));
  const monthlyTotals: MonthlyAssignmentTotal[] = [];
  const differentAmounts: DifferentAssignmentItem[] = [];

  for (const month of months) {
    const cycle = cycleByMonth.get(month) ?? null;
    const actualTotal = actualTotalByMonth.get(month) ?? 0;
    let sakuTotal = 0;

    if (cycle) {
      for (const alloc of sakuAllocations) {
        if (alloc.cycleId === cycle.id) sakuTotal += alloc.amount;
      }

      const catIds = new Set<string>();
      for (const alloc of sakuAllocations) {
        if (alloc.cycleId === cycle.id && alloc.amount !== 0) catIds.add(alloc.categoryId);
      }
      for (const key of actualAllocByMonthCat.keys()) {
        if (key.startsWith(`${month}:`)) catIds.add(key.slice(month.length + 1));
      }

      for (const categoryId of catIds) {
        const sakuAmount = sakuAllocMap.get(`${cycle.id}:${categoryId}`) ?? 0;
        const actualAmount = actualAllocByMonthCat.get(`${month}:${categoryId}`) ?? 0;
        if (sakuAmount !== actualAmount) {
          differentAmounts.push({
            key: `assign:${cycle.id}:${categoryId}`,
            nominalMonth: month,
            cycleId: cycle.id,
            cycleStartDate: cycle.startDate,
            cycleEndDate: cycle.endDate,
            categoryId,
            categoryName: sakuCategoryById.get(categoryId)?.name ?? categoryId,
            actualAmount,
            sakuAmount,
            difference: actualAmount - sakuAmount,
          });
        }
      }
    }

    if (actualTotal !== 0 || sakuTotal !== 0) {
      monthlyTotals.push({
        nominalMonth: month,
        cycleId: cycle?.id ?? null,
        cycleStartDate: cycle?.startDate ?? null,
        cycleEndDate: cycle?.endDate ?? null,
        actualTotal,
        sakuTotal,
        difference: actualTotal - sakuTotal,
      });
    }
  }

  return { monthlyTotals, differentAmounts, missingInSaku };
}
