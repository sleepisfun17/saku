import { sumMoney } from "./money";

type BalanceEntry = { id: string; date: string; amount: number; parentTransactionId: string | null };

export function runningLedgerBalance(entries: readonly BalanceEntry[], today: string) {
  const byTransaction = new Map<string, number>();
  let balance = 0;
  let todayBalance = 0;
  const roots = entries.filter(({ parentTransactionId }) => !parentTransactionId)
    .sort((left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id));
  for (const entry of roots) {
    balance = sumMoney([balance, entry.amount]);
    byTransaction.set(entry.id, balance);
    if (entry.date <= today) todayBalance = balance;
  }
  return { byTransaction, todayBalance };
}

type StatementEntry = BalanceEntry & { status: "uncleared" | "cleared" | "reconciled" };

export function statementBalance(entries: readonly StatementEntry[], date: string, checked: ReadonlySet<string>) {
  return sumMoney(entries.filter((entry) => !entry.parentTransactionId && entry.date <= date
    && (entry.status === "reconciled" || checked.has(entry.id))).map(({ amount }) => amount));
}
