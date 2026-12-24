import { formatMoneyInput, minorUnits, sumMoney, tryEvaluateMoneyExpression } from "./money";

/** A line being typed. Its amount follows the transaction's direction; a minus sign takes it off the total. */
export type SplitLine = { id: number; categoryId: string; amount: string; notes: string };

export type SplitProblem =
  | { kind: "total" | "invalid" | "missing" | "nothing" }
  | { kind: "left" | "over"; amount: number };

type StoredSplit = { categoryId: string | null; amount: number; notes: string };

/** Stored lines have no order of their own, so the largest part comes first. */
export function largestFirst<T extends { amount: number }>(lines: T[]): T[] {
  return [...lines].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
}

export function newSplitLines(categoryId: string): SplitLine[] {
  return [
    { id: 0, categoryId, amount: "", notes: "" },
    { id: 1, categoryId: "", amount: "", notes: "" },
  ];
}

export function storedSplitLines(children: StoredSplit[], parentAmount: number, symbol: string, decimals: number): SplitLine[] {
  const direction = parentAmount > 0 ? 1 : -1;
  return largestFirst(children).map((child, id) => ({
    id, categoryId: child.categoryId ?? "", notes: child.notes,
    amount: formatMoneyInput(minorUnits(child.amount * direction), symbol, decimals),
  }));
}

/**
 * Works out every line against the total (a positive amount). The first empty line takes whatever the others leave.
 * `amounts` may only be saved when `problem` is null.
 */
export function resolveSplits(lines: Pick<SplitLine, "amount">[], total: number | null, symbol: string, decimals: number) {
  const restIndex = lines.findIndex(({ amount }) => !amount.trim());
  const amounts = lines.map(({ amount }) => (amount.trim() ? tryEvaluateMoneyExpression(amount, decimals, symbol) : null));
  const result = (problem: SplitProblem | null) => ({ amounts, restIndex, problem });

  if (!total) return result({ kind: "total" });
  if (lines.some(({ amount }, index) => amount.trim() && amounts[index] === null)) return result({ kind: "invalid" });

  const left = minorUnits(total - sumMoney(amounts.map((amount) => amount ?? 0)));
  if (left < 0) return result({ kind: "over", amount: -left });
  if (restIndex === -1) return result(left ? { kind: "left", amount: left } : null);
  if (!left) return result({ kind: "nothing" });
  amounts[restIndex] = left;
  return result(amounts.includes(null) ? { kind: "missing" } : null);
}
