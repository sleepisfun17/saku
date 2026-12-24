import { describe, expect, it } from "vitest";
import { monthBills, monthGrid, sortBills, type Bill } from "./bills";
import { brandLogo } from "./brandLogos";

const bill = (title: string, dueDate: string, amount: number, status: Bill["status"] = "open"): Bill =>
  ({ key: title + dueDate, source: "recurring", id: title, accountId: "bank", accountName: "Bank", title, dueDate, dueDateEnd: null, amount, status });
const paydays = ["2026-11-25", "2026-12-25", "2027-01-25"];
const bills = [
  bill("Card", "2026-11-28", 500, "overdue"), bill("Gym", "2026-11-05", 70, "paid"), bill("Tax", "2026-11-06", 90, "skipped"),
  bill("Water", "2026-12-10", 30, "overdue"), bill("Net", "2026-12-15", 40, "paid"), bill("Music", "2026-12-18", 10), bill("Rent", "2026-12-27", 800),
  bill("Gym", "2027-01-05", 70), bill("Rent", "2027-01-27", 800),
];
const month = (value: string, today = "2026-12-17") => monthBills(bills, value, today, paydays);

describe("monthBills", () => {
  it("counts what is unpaid this month, with older unpaid bills carried over", () => {
    expect(month("2026-12")).toMatchObject({ period: "current", total: 1340, payday: "2026-12-25", beforePayday: 540 });
    expect(month("2026-12").list.map(({ title }) => title)).toEqual(["Card", "Water", "Music", "Rent"]);
  });

  it("looks to next month's payday once this month's has come", () => {
    expect(month("2026-12", "2026-12-25")).toMatchObject({ payday: "2027-01-25", beforePayday: 1410 });
  });

  it("keeps a later month to its own bills", () => {
    expect(month("2027-01")).toMatchObject({ period: "future", total: 870, payday: "2027-01-25", beforePayday: 70 });
  });

  it("totals only what was paid in a past month but lists everything", () => {
    expect(month("2026-11")).toMatchObject({ period: "past", total: 70, payday: null });
    expect(month("2026-11").list).toHaveLength(3);
  });
});

it("sorts overdue bills first", () => {
  expect(sortBills(month("2026-12").list, "date").map(({ title }) => title)).toEqual(["Card", "Water", "Music", "Rent"]);
  expect(sortBills(month("2026-12").list, "amount").map(({ title }) => title)).toEqual(["Card", "Water", "Rent", "Music"]);
});

it("starts every month grid on a Monday", () => {
  expect([monthGrid("2026-12")[0], monthGrid("2026-12")[41]]).toEqual(["2026-11-30", "2027-01-10"]);
  expect(monthGrid("2026-02")[0]).toBe("2026-01-26");
  expect(monthGrid("2027-02")[0]).toBe("2027-02-01");
});

describe("brandLogo", () => {
  const same = (left: string, right: string) => expect(brandLogo(left)?.path).toBe(brandLogo(right)!.path);
  it("finds the most specific brand in a title", () => {
    same("Netflix family plan", "netflix");
    same("YouTube Music", "youtube music");
    same("iCloud+ 200GB", "icloud");
    same("Google One", "google");
    expect(brandLogo("YouTube Music")!.path).not.toBe(brandLogo("YouTube Premium")!.path);
  });

  it("doesn't mistake everyday words for brands", () => {
    for (const title of ["Rent", "Phone line", "Steam cleaning", "Honda loan", "Listrik", "家賃", "", "constructor"]) expect(brandLogo(title)).toBeNull();
  });
});
