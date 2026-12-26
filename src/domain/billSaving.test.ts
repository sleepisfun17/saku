import { expect, it } from "vitest";
import { billSaving, isUnevenBill, perPayday, savingToAdd, yearTotal } from "./billSaving";

const schedule = { startDate: "2027-01-31", amount: 100, monthAmounts: { 1: 250, 2: 999 } };
const paydays = ["2027-01-08", "2027-02-10", "2027-03-10"];

it("adds up a year for every kind of repeat", () => {
  const total = (interval: Parameters<typeof yearTotal>[0]["interval"]) => yearTotal({ ...schedule, interval });
  expect(total("monthly")).toBe(250 + 999 + 10 * 100);
  expect(total("bimonthly")).toBe(250 + 5 * 100);
  expect([total("weekly"), total("payday"), total("yearly")]).toEqual([5200, 1200, 100]);
});

it("knows which bills need saving up for", () => {
  const uneven = (interval: Parameters<typeof yearTotal>[0]["interval"], monthAmounts = {}) => isUnevenBill({ interval, monthAmounts });
  expect([uneven("monthly"), uneven("weekly"), uneven("payday")]).toEqual([false, false, false]);
  expect([uneven("monthly", { 1: 5 }), uneven("bimonthly"), uneven("yearly")]).toEqual([true, true, true]);
});

it("rounds the payday amount up, so twelve of them always cover the year", () => {
  expect([perPayday(120_000), perPayday(120_001), perPayday(1), perPayday(159_236)]).toEqual([10_000, 10_100, 1, 13_300]);
});

it("asks for the rest of this payday's amount before anything extra", () => {
  const plan = (available: number, budgeted: number) => billSaving({ yearly: 120_000, available, budgeted, paydays, bills: [
    { date: "2027-02-20", amount: 9_000 }, { date: "2027-01-20", amount: 22_000 }, { date: "2027-03-20", amount: 14_000 },
  ] });
  // January needs 12,000 beyond its own payday; by March that has grown to 15,000.
  const january = { amount: 2_000, date: "2027-01-20" };
  const march = { amount: 5_000, date: "2027-03-20" };
  expect(plan(0, 0)).toEqual({ each: 10_000, now: 10_000, first: january, most: march });
  expect(plan(4_000, 4_000)).toEqual({ each: 10_000, now: 6_000, first: january, most: march });
  expect(plan(13_000, 13_000)).toEqual({ each: 10_000, now: 0, first: { ...march, amount: 2_000 }, most: null });
  expect(plan(15_000, 0)).toEqual({ each: 10_000, now: 0, first: null, most: null });
  expect(plan(-1_000, 0)).toMatchObject({ now: 10_000, first: { amount: 3_000 }, most: { amount: 6_000 } });
});

it("needs nothing when no bill is left", () => {
  expect(billSaving({ yearly: 1200, available: 0, budgeted: 0, bills: [], paydays })).toEqual({ each: 100, now: 0, first: null, most: null });
});

it("offers this payday's amount first, then all the extra, and nothing the budget can't cover", () => {
  const first = { amount: 471, date: "2027-02-05" };
  const most = { amount: 3471, date: "2027-04-05" };
  expect(savingToAdd({ now: 250, first, most }, 5000)).toBe(250);
  expect(savingToAdd({ now: 250, first, most }, 249)).toBeNull();
  expect(savingToAdd({ now: 0, first, most }, 3471)).toBe(3471);
  expect(savingToAdd({ now: 0, first, most }, 3470)).toBe(471);
  expect(savingToAdd({ now: 0, first, most: null }, 470)).toBeNull();
  expect(savingToAdd({ now: 0, first: null, most: null }, 1200)).toBeNull();
});
