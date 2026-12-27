import { describe, expect, it } from "vitest";
import { compareAssignments, compareTransactions, type CompareSakuTransaction } from "./actualCompare";
import type { ActualBackup } from "./actualImporter";

function baseBackup(overrides: Partial<ActualBackup> = {}): ActualBackup {
  return {
    name: "Test Budget",
    accounts: [{ id: "act-acc-1", externalId: "act-acc-1", name: "Cash", type: "checking", onBudget: true, closed: false }],
    categoryGroups: [],
    categories: [
      { id: "act-cat-1", externalId: "act-cat-1", groupId: "g1", name: "Food", sortOrder: 0, isIncome: false, hidden: false },
      { id: "act-cat-2", externalId: "act-cat-2", groupId: "g1", name: "Transport", sortOrder: 1, isIncome: false, hidden: false },
    ],
    payees: [{ id: "act-pay-1", externalId: "act-pay-1", name: "Mart", transferAccountId: null }],
    transactions: [],
    allocations: [],
    rolloverThrough: null,
    roundedAmounts: 0,
    unbalancedSplits: 0,
    ...overrides,
  };
}

function baseSakuTx(overrides: Partial<CompareSakuTransaction> = {}): CompareSakuTransaction {
  return {
    id: "saku-tx-1",
    externalId: "act-tx-1",
    accountId: "saku-acc-1",
    categoryId: "saku-cat-1",
    payeeId: "saku-pay-1",
    date: "2026-12-01",
    amount: -5000,
    notes: "Lunch",
    cleared: true,
    kind: "regular",
    transferTransactionId: null,
    isSplitParent: false,
    parentTransactionId: null,
    locked: false,
    lockReason: null,
    ...overrides,
  };
}

const sakuAccounts = [{ id: "saku-acc-1", name: "Cash", externalId: "act-acc-1" }];
const sakuCategories = [
  { id: "saku-cat-1", name: "Food", externalId: "act-cat-1" },
  { id: "saku-cat-2", name: "Transport", externalId: "act-cat-2" },
];
const sakuPayees = [{ id: "saku-pay-1", name: "Mart", externalId: "act-pay-1" }];

describe("compareTransactions", () => {
  it("reports no differences when transactions match", () => {
    const result = compareTransactions({
      sakuAccounts,
      sakuCategories,
      sakuPayees,
      sakuTransactions: [baseSakuTx()],
      actualBackup: baseBackup({
        transactions: [
          {
            id: "act-tx-1",
            externalId: "act-tx-1",
            accountId: "act-acc-1",
            categoryId: "act-cat-1",
            payeeId: "act-pay-1",
            date: "2026-12-01",
            amount: -5000,
            notes: "Lunch",
            status: "cleared",
            kind: "regular",
            transferTransactionId: null,
            isSplitParent: false,
            parentTransactionId: null,
          },
        ],
      }),
    });

    expect(result.changed).toHaveLength(0);
    expect(result.onlyInActual).toHaveLength(0);
    expect(result.onlyInSaku).toHaveLength(0);
    expect(result.accounts[0]).toMatchObject({ sakuBalance: -5000, actualBalance: -5000, differenceCount: 0 });
  });

  it("detects changed fields and preserves lock status", () => {
    const result = compareTransactions({
      sakuAccounts,
      sakuCategories,
      sakuPayees,
      sakuTransactions: [baseSakuTx({ amount: -4500, notes: "Old", locked: true, lockReason: "reconciled" })],
      actualBackup: baseBackup({
        transactions: [
          {
            id: "act-tx-1",
            externalId: "act-tx-1",
            accountId: "act-acc-1",
            categoryId: "act-cat-2",
            payeeId: "act-pay-1",
            date: "2026-12-02",
            amount: -5000,
            notes: "New",
            status: "uncleared",
            kind: "regular",
            transferTransactionId: null,
            isSplitParent: false,
            parentTransactionId: null,
          },
        ],
      }),
    });

    expect(result.changed).toHaveLength(1);
    expect(result.changed[0].changedFields).toEqual(["date", "amount", "category", "notes", "cleared"]);
    expect(result.changed[0].locked).toBe(true);
    expect(result.changed[0].lockReason).toBe("reconciled");
  });

  it("detects split differences", () => {
    const result = compareTransactions({
      sakuAccounts,
      sakuCategories,
      sakuPayees,
      sakuTransactions: [
        baseSakuTx({ id: "sp-1", externalId: "act-sp-1", isSplitParent: true, categoryId: null, amount: -5000 }),
        baseSakuTx({ id: "sc-1", externalId: "act-sc-1", parentTransactionId: "sp-1", categoryId: "saku-cat-1", amount: -3000 }),
        baseSakuTx({ id: "sc-2", externalId: "act-sc-2", parentTransactionId: "sp-1", categoryId: "saku-cat-2", amount: -2000 }),
      ],
      actualBackup: baseBackup({
        transactions: [
          {
            id: "act-sp-1",
            externalId: "act-sp-1",
            accountId: "act-acc-1",
            categoryId: null,
            payeeId: "act-pay-1",
            date: "2026-12-01",
            amount: -5000,
            notes: "Lunch",
            status: "cleared",
            kind: "regular",
            transferTransactionId: null,
            isSplitParent: true,
            parentTransactionId: null,
          },
          {
            id: "act-sc-1",
            externalId: "act-sc-1",
            accountId: "act-acc-1",
            categoryId: "act-cat-1",
            payeeId: "act-pay-1",
            date: "2026-12-01",
            amount: -3500,
            notes: "Lunch",
            status: "cleared",
            kind: "regular",
            transferTransactionId: null,
            isSplitParent: false,
            parentTransactionId: "act-sp-1",
          },
          {
            id: "act-sc-2",
            externalId: "act-sc-2",
            accountId: "act-acc-1",
            categoryId: "act-cat-2",
            payeeId: "act-pay-1",
            date: "2026-12-01",
            amount: -1500,
            notes: "Lunch",
            status: "cleared",
            kind: "regular",
            transferTransactionId: null,
            isSplitParent: false,
            parentTransactionId: "act-sp-1",
          },
        ],
      }),
    });

    expect(result.changed).toHaveLength(1);
    expect(result.changed[0].changedFields).toEqual(["splits"]);
  });

  it("flags possible duplicates within +-3 days for onlyInActual", () => {
    const result = compareTransactions({
      sakuAccounts,
      sakuCategories,
      sakuPayees,
      sakuTransactions: [
        baseSakuTx({ id: "saku-local-1", externalId: null, date: "2026-12-03", amount: -1200 }),
        baseSakuTx({ id: "saku-local-far", externalId: null, date: "2026-12-10", amount: -1200 }),
      ],
      actualBackup: baseBackup({
        transactions: [
          {
            id: "act-new-1",
            externalId: "act-new-1",
            accountId: "act-acc-1",
            categoryId: "act-cat-1",
            payeeId: "act-pay-1",
            date: "2026-12-01",
            amount: -1200,
            notes: "Coffee",
            status: "cleared",
            kind: "regular",
            transferTransactionId: null,
            isSplitParent: false,
            parentTransactionId: null,
          },
        ],
      }),
    });

    expect(result.onlyInActual).toHaveLength(1);
    expect(result.onlyInActual[0].possibleDuplicates).toHaveLength(1);
    expect(result.onlyInActual[0].possibleDuplicates[0].sakuTransactionId).toBe("saku-local-1");
    expect(result.onlyInSaku).toHaveLength(2);
    expect(result.onlyInSaku.every((item) => !item.deletedInActual)).toBe(true);
  });

  it("marks transactions deleted in Actual", () => {
    const result = compareTransactions({
      sakuAccounts,
      sakuCategories,
      sakuPayees,
      sakuTransactions: [baseSakuTx({ externalId: "act-deleted-1" })],
      actualBackup: baseBackup(),
    });

    expect(result.onlyInSaku).toHaveLength(1);
    expect(result.onlyInSaku[0].deletedInActual).toBe(true);
  });

  it("does not report a bridge receipt as deleted in Actual", () => {
    const result = compareTransactions({
      sakuAccounts,
      sakuCategories,
      sakuPayees,
      sakuTransactions: [baseSakuTx({ externalId: "pantry-pulse:receipt:42" })],
      actualBackup: baseBackup(),
    });

    expect(result.onlyInSaku).toHaveLength(1);
    expect(result.onlyInSaku[0].deletedInActual).toBe(false);
  });
});

describe("compareAssignments", () => {
  it("compares monthly totals, different amounts, and missing envelopes", () => {
    const result = compareAssignments({
      sakuCategories,
      sakuCycles: [{ id: 1, nominalMonth: "2026-12", startDate: "2026-12-10", endDate: "2027-01-07" }],
      sakuAllocations: [
        { cycleId: 1, categoryId: "saku-cat-1", amount: 80000 },
        { cycleId: 1, categoryId: "saku-cat-2", amount: 10000 },
      ],
      actualBackup: baseBackup({
        categories: [
          ...baseBackup().categories,
          { id: "act-cat-missing", externalId: "act-cat-missing", groupId: "g1", name: "Gifts", sortOrder: 2, isIncome: false, hidden: false },
        ],
        allocations: [
          { kind: "envelope", externalId: "a1", nominalMonth: "2026-12", categoryId: "act-cat-1", amount: 75000, sourceCarryover: null },
          { kind: "envelope", externalId: "a2", nominalMonth: "2026-12", categoryId: "act-cat-2", amount: 10000, sourceCarryover: null },
          { kind: "envelope", externalId: "a3", nominalMonth: "2026-12", categoryId: "act-cat-missing", amount: 5000, sourceCarryover: null },
        ],
      }),
    });

    expect(result.monthlyTotals).toHaveLength(1);
    expect(result.monthlyTotals[0]).toMatchObject({
      nominalMonth: "2026-12",
      actualTotal: 90000,
      sakuTotal: 90000,
      difference: 0,
    });
    expect(result.differentAmounts).toHaveLength(1);
    expect(result.differentAmounts[0]).toMatchObject({
      categoryId: "saku-cat-1",
      actualAmount: 75000,
      sakuAmount: 80000,
      difference: -5000,
    });
    expect(result.missingInSaku).toHaveLength(1);
    expect(result.missingInSaku[0]).toMatchObject({
      actualCategoryId: "act-cat-missing",
      categoryName: "Gifts",
      actualAmount: 5000,
    });
  });
});
