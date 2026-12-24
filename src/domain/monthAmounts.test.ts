import { describe, expect, it } from "vitest";
import { amountForMonth, compareMonths, fillMonths, pastBills, roundingSteps, roundUpTo, scheduleMonths, suggestedPercent } from "./monthAmounts";

const today = "2026-12-24";

describe("pastBills", () => {
  it("puts each payment in the month of the closest due date", () => {
    // Due on the last day of every other month, but usually taken on the next business day.
    const water = [["2025-12-01", 4000], ["2026-02-02", 4500], ["2026-03-31", 4200], ["2026-06-01", 5100]]
      .map(([date, amount]) => ({ date: String(date), amount: Number(amount) }));
    expect(pastBills(water, { startDate: "2027-01-31", interval: "bimonthly", windowDays: 0 }, today)).toEqual([
      { month: "2025-11", amount: 4000 }, { month: "2026-01", amount: 4500 }, { month: "2026-03", amount: 4200 }, { month: "2026-05", amount: 5100 },
    ]);
  });

  it("counts the due window, adds payments up, and leaves out refunds, old and future payments", () => {
    const payments = [["2024-11-20", 9], ["2026-08-05", 100], ["2026-08-21", 50], ["2026-09-20", -30], ["2026-12-25", 70]]
      .map(([date, amount]) => ({ date: String(date), amount: Number(amount) }));
    // With a 20-day window, 5 August is inside July's window (20 July to 9 August).
    expect(pastBills(payments, { startDate: "2020-01-20", interval: "monthly", windowDays: 20 }, today))
      .toEqual([{ month: "2026-07", amount: 100 }, { month: "2026-08", amount: 50 }]);
  });
});

describe("filling months", () => {
  const bills = [
    { month: "2025-10", amount: 7000 }, { month: "2025-11", amount: 8000 }, { month: "2025-12", amount: 9000 },
    { month: "2026-01", amount: 15010 }, { month: "2026-05", amount: 7400 },
    { month: "2026-10", amount: 10500 }, { month: "2026-11", amount: 12000 }, { month: "2026-12", amount: 13500 },
  ];

  it("uses the latest bill for each month and adjusts only the ones before the household changed", () => {
    expect(fillMonths(bills, null).get(1)).toEqual({ amount: 15010, from: "2026-01", estimated: false });
    const filled = fillMonths(bills, { month: "2026-05", percent: 50 });
    expect([...filled.keys()].sort((a, b) => a - b)).toEqual([1, 5, 10, 11, 12]);
    expect(filled.get(1)).toEqual({ amount: 22600, from: "2026-01", estimated: true });
    expect(filled.get(5)).toEqual({ amount: 7400, from: "2026-05", estimated: false });
    expect(filled.get(12)).toEqual({ amount: 13500, from: "2026-12", estimated: false });
  });

  it("keeps small and lowered amounts sensible", () => {
    const at = (amount: number, percent: number) => fillMonths([{ month: "2026-01", amount }], { month: "2026-05", percent }).get(1)!.amount;
    expect([at(99, 50), at(1, -90), at(10_000, -50), at(4_503_599_627_370_000, 0)]).toEqual([149, 1, 5000, 4_503_599_627_370_000]);
  });

  it("compares the latest bill with the one a year before, unadjusted", () => {
    const compared = compareMonths(bills);
    expect(compared.get(12)).toEqual({ latest: { month: "2026-12", amount: 13500 }, before: { month: "2025-12", amount: 9000 } });
    expect(compared.get(1)).toEqual({ latest: { month: "2026-01", amount: 15010 }, before: null });
    expect(compared.has(2)).toBe(false);
  });

  it("offers rounding steps that fit the amounts, and always rounds up", () => {
    expect(roundingSteps([7400, 22600])).toEqual([100, 500, 1000]);
    expect(roundingSteps([2_260_000])).toEqual([10_000, 50_000, 100_000]);
    expect(roundingSteps([])).toEqual([1, 5, 10]);
    expect([roundUpTo(7401n, 500n), roundUpTo(7500n, 500n), roundUpTo(22_600n, 1000n)]).toEqual([7500, 7500, 23_000]);
  });

  it("suggests the rise from matching months, or nothing without any", () => {
    expect(suggestedPercent(bills, "2026-05")).toBe(50);
    expect(suggestedPercent(bills, "2027-01")).toBeNull();
    expect(suggestedPercent([{ month: "2025-06", amount: 200 }, { month: "2026-06", amount: 150 }], "2026-05")).toBe(-25);
  });
});

it("knows which months a schedule falls in, and uses the usual amount for the rest", () => {
  expect(scheduleMonths("2027-01-31", "bimonthly")).toEqual([1, 3, 5, 7, 9, 11]);
  expect(scheduleMonths("2026-12-05", "bimonthly")).toEqual([2, 4, 6, 8, 10, 12]);
  expect(scheduleMonths("2027-01-31", "monthly")).toHaveLength(12);
  const schedule = { amount: -100, monthAmounts: { 1: -230 } };
  expect([amountForMonth(schedule, "2027-01"), amountForMonth(schedule, "2027-02")]).toEqual([-230, -100]);
});
