import { describe, expect, it } from "vitest";
import { cycleForMonth, generateCycles } from "./cycleEngine";
import { availableToBudget, closeCycle, envelopeBalances, fixedBillDueDate, goalTargetDate, suggestedFunding, type Envelope } from "./envelopeEngine";
import { formatMoney, parseMoney, sumMoney } from "./money";

const settings = { paydayDay: 25, weekendRule: "exact" } as const;
const cycle = cycleForMonth("2025-01", settings);

describe("envelopes", () => {
  it("combines assignments, signed activity and carryover", () => {
    const rows = envelopeBalances([{ categoryId: "food", budgeted: 700, activity: -750, rolloverMode: "carry_over" }], new Map([["food", 100]]));
    expect(rows[0]).toMatchObject({ carried: 100, available: 50 });
    expect(availableToBudget(420, rows)).toBe(370);
  });

  it("preserves both surpluses and deficits for carry over", () => {
    const result = closeCycle([
      { categoryId: "food", budgeted: 0, activity: 0, available: 10, rolloverMode: "carry_over" },
      { categoryId: "rent", budgeted: 0, activity: 0, available: -5, rolloverMode: "carry_over" },
    ]);
    expect([...result.rollover]).toEqual([["food", 10], ["rent", -5]]);
    expect(result.releasedToBudget).toBe(0);
  });

  it("resets both signs and adjusts available money by the net released funds", () => {
    const rows = envelopeBalances([
      { categoryId: "phone", budgeted: 500, activity: -450, rolloverMode: "reset_zero" },
      { categoryId: "fun", budgeted: 500, activity: -520, rolloverMode: "reset_zero" },
    ], new Map());
    const result = closeCycle(rows);
    expect(result.releasedToBudget).toBe(30);
    expect(result.rollover.size).toBe(0);
    expect(availableToBudget(100, envelopeBalances(rows.map((row) => ({ ...row, activity: 0, budgeted: 0 })), result.rollover))).toBe(100);
  });

  it("sweeps positive amounts only, retaining a deficit and avoiding an immediate onward sweep", () => {
    const rows: Envelope[] = [
      { categoryId: "fun", budgeted: 55, activity: -10, rolloverMode: "sweep_to_category", sweepTargetId: "save" },
      { categoryId: "save", budgeted: 25, activity: 0, rolloverMode: "sweep_to_category", sweepTargetId: "travel" },
      { categoryId: "food", budgeted: 10, activity: -20, rolloverMode: "sweep_to_category", sweepTargetId: "save" },
      { categoryId: "travel", budgeted: 10, activity: 0, rolloverMode: "carry_over" },
    ];
    const result = closeCycle(envelopeBalances(rows, new Map()));
    expect(result.rollover).toEqual(new Map([["save", 45], ["travel", 35], ["food", -10]]));
    expect(result.releasedToBudget).toBe(0);
    expect(() => closeCycle(envelopeBalances(rows.slice(0, 1), new Map()))).toThrow(/sweep target/i);
  });

  it("works with fixed, capped and dated funding goals", () => {
    const later = generateCycles("2025-02", "2025-05", settings);
    expect(suggestedFunding({ type: "none" }, 0, 0, cycle, later)).toBe(0);
    expect(suggestedFunding({ type: "fixed_per_cycle", amount: 100 }, 500, 44, cycle, later)).toBe(56);
    expect(suggestedFunding({ type: "cap_max", amount: 100 }, 120, 0, cycle, later)).toBe(0);
    expect(suggestedFunding({ type: "target_by_date", amount: 101, targetDate: "2025-03-25" }, 0, 0, cycle, later)).toBe(34);
    expect(suggestedFunding({ type: "target_by_date", amount: 101, targetDate: "2025-03-25" }, 34, 34, cycle, later)).toBe(0);
    expect(suggestedFunding({ type: "target_by_date", amount: 101, targetDate: "2025-01-24" }, 0, 0, cycle, later)).toBe(101);
  });

  it("moves a repeating goal to its next date after the cycle that contains it", () => {
    const yearly = (startDate: string) => goalTargetDate("2025-03-01", 12, { startDate });
    expect(yearly("2025-01-25")).toBe("2025-03-01");
    expect(yearly("2025-02-25")).toBe("2025-03-01"); // the cycle that contains the due date
    expect(yearly("2025-03-25")).toBe("2026-03-01");
    expect(yearly("2028-02-25")).toBe("2028-03-01");
    expect(goalTargetDate("2025-03-01", null, { startDate: "2026-01-25" })).toBe("2025-03-01");
    expect(goalTargetDate("2024-02-29", 12, { startDate: "2025-03-10" })).toBe("2026-02-28");
    expect(goalTargetDate("2024-02-29", 12, { startDate: "2027-03-10" })).toBe("2028-02-29");
    expect(goalTargetDate("2025-01-31", 1, { startDate: "2025-02-25" })).toBe("2025-02-28");
    expect(goalTargetDate("2025-01-31", 1, { startDate: "2025-03-25" })).toBe("2025-03-31");
    expect(goalTargetDate("2025-01-15", 6, { startDate: "2025-08-25" })).toBe("2026-01-15");
    expect(() => goalTargetDate("2025-01-15", 25, { startDate: "2025-08-25" })).toThrow();

    // After the yearly payment empties the envelope, saving restarts across the next twelve cycles.
    const after = cycleForMonth("2025-03", settings);
    const later = generateCycles("2025-03", "2026-04", settings);
    expect(suggestedFunding({ type: "target_by_date", amount: 1200, targetDate: "2025-03-01", repeatMonths: 12 }, 0, 0, after, later)).toBe(100);
    expect(suggestedFunding({ type: "target_by_date", amount: 1200, targetDate: "2025-03-01" }, 0, 0, after, later)).toBe(1200);
    expect(suggestedFunding({ type: "target_by_date", amount: 1200, targetDate: "2025-03-01", repeatMonths: 12 }, 1200, 0, after, later)).toBe(0);
  });

  it("finds bills due within the selected cycle and clamps shorter months", () => {
    expect(fixedBillDueDate(cycle, 3)).toBe("2025-02-03");
    expect(fixedBillDueDate(cycleForMonth("2025-02", settings), 31)).toBe("2025-02-28");
  });
});

describe("minor units", () => {
  it("round-trips amounts with exact integer conversion", () => {
    expect(parseMoney("-123.45", 2)).toBe(-12345);
    expect(parseMoney("42", 0)).toBe(42);
    expect(formatMoney(-123456, "$", 2)).toBe("-$1,234.56");
    expect(formatMoney(42, "¥", 0)).toBe("¥42");
    expect(() => parseMoney("42.01", 0)).toThrow();
    expect(() => parseMoney("90071992547409.92", 2)).toThrow();
    expect(sumMoney([Number.MAX_SAFE_INTEGER, 1, -1])).toBe(Number.MAX_SAFE_INTEGER);
  });
});
