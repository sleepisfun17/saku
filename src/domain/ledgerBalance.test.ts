import { describe, expect, it } from "vitest";
import { runningLedgerBalance, statementBalance } from "./ledgerBalance";

const entries = [
  { id: "future", date: "2026-12-01", amount: -1000, parentTransactionId: null, status: "cleared" },
  { id: "split-child", date: "2026-11-28", amount: -300, parentTransactionId: "split", status: "cleared" },
  { id: "split", date: "2026-11-28", amount: -500, parentTransactionId: null, status: "uncleared" },
  { id: "opening", date: "2026-11-20", amount: 5000, parentTransactionId: null, status: "reconciled" },
  { id: "coffee", date: "2026-11-28", amount: -150, parentTransactionId: null, status: "cleared" },
] as const;

describe("ledger balances", () => {
  it("calculates the running balance once per root transaction and keeps today separate from upcoming entries", () => {
    const result = runningLedgerBalance(entries, "2026-11-28");
    expect([...result.byTransaction]).toEqual([["opening", 5000], ["coffee", 4850], ["split", 4350], ["future", 3350]]);
    expect(result.todayBalance).toBe(4350);
  });

  it("includes the checked and previously reconciled roots through the statement date", () => {
    expect(statementBalance(entries, "2026-11-28", new Set(["split", "split-child", "future"]))).toBe(4500);
    expect(statementBalance(entries, "2026-11-27", new Set(["split", "coffee"]))).toBe(5000);
  });
});
