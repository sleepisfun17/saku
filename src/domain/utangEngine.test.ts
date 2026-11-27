import { describe, expect, it } from "vitest";
import { openUtang, repayUtang, summarizeUtang } from "./utangEngine";

describe("utang", () => {
  it.each([["lent", -1], ["borrowed", 1]] as const)("records partial and full repayments for %s", (direction, sign) => {
    const { record, cashMovement } = openUtang(direction, 5000);
    expect(cashMovement).toBe(sign * 5000);
    expect(record.status).toBe("open");
    const partial = repayUtang(record, 1200);
    expect(partial).toEqual({ remainingAmount: 3800, status: "partial", cashMovement: -sign * 1200 });
    const settled = repayUtang({ ...record, ...partial }, 3800);
    expect(settled).toEqual({ remainingAmount: 0, status: "settled", cashMovement: -sign * 3800 });
    expect(() => repayUtang({ ...record, ...settled }, 1)).toThrow(/remaining balance/);
  });

  it.each([0, -1, 0.1, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1])("rejects invalid principal and payment amounts (%s)", (amount) => {
    expect(() => openUtang("lent", amount)).toThrow();
    expect(() => repayUtang(openUtang("borrowed", 100).record, amount)).toThrow();
  });

  it("rejects overpayments and summarizes net exposure using remaining balances", () => {
    const lent = openUtang("lent", 100).record;
    const borrowed = openUtang("borrowed", 70).record;
    expect(() => repayUtang(lent, 101)).toThrow();
    expect(summarizeUtang([{ ...lent, ...repayUtang(lent, 50) }, borrowed])).toEqual({ owedToMe: 50, iOwe: 70, netPosition: -20 });
  });
});
