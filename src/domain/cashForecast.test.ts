import { describe, expect, it } from "vitest";
import { projectCashBalance } from "./cashForecast";

const cycle = { nominalMonth: "2026-11", startDate: "2026-11-10", endDate: "2026-12-09" };
const input = { balance: 30000, today: "2026-11-27", cycle };

describe("pay-cycle cash projections", () => {
  it("reports a shortfall before a later deposit even when the cycle ends positive", () => {
    const events = [
      { id: "paycheck", label: "Income", date: "2026-12-05", amount: 7000 },
      { id: "rent", label: "Rent", date: "2026-12-01", amount: -24000 },
      { id: "next", label: "Next cycle bill", date: "2026-12-10", amount: -50000 },
    ];
    expect(projectCashBalance({ ...input, events })).toMatchObject({ projectedBalance: 13000, safeToSpend: 6000, shortfall: null });
    const projected = projectCashBalance({ ...input, events, extraSpending: 8000 });
    expect(projected.projectedBalance).toBe(5000);
    expect(projected.safeToSpend).toBe(0);
    expect(projected.shortfall).toEqual({ date: "2026-12-01", balance: -2000 });
    expect(projected.timeline.map(({ date, balance }) => [date, balance])).toEqual([
      ["2026-11-27", 22000], ["2026-12-01", -2000], ["2026-12-05", 5000],
    ]);
  });

  it("checks spending today before including deposits expected later today", () => {
    const result = projectCashBalance({ ...input, extraSpending: 31000,
      events: [{ id: "income", label: "Deposit", date: input.today, amount: 20000 }] });
    expect(result.projectedBalance).toBe(19000);
    expect(result.safeToSpend).toBe(0);
    expect(result.shortfall).toEqual({ date: input.today, balance: -1000 });
  });

  it("accepts activity on the cycle's last day and tracks an existing overdraft", () => {
    const result = projectCashBalance({ ...input, balance: -10, events: [
      { id: "end", label: "End of cycle income", date: cycle.endDate, amount: 11 },
    ] });
    expect(result.projectedBalance).toBe(1);
    expect(result.shortfall).toEqual({ date: input.today, balance: -10 });
    expect(() => projectCashBalance({ ...input, events: [], extraSpending: 1.25 })).toThrow(/integer/);
  });

  it("starts safe-to-spend at the current balance when all forecast movements are deposits", () => {
    expect(projectCashBalance({ ...input, events: [{ id: "deposit", date: "2026-12-05", label: "Deposit", amount: 1234 }] }))
      .toMatchObject({ projectedBalance: 31234, safeToSpend: 30000 });
  });
});
