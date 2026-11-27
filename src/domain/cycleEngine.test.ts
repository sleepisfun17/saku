import { describe, expect, it } from "vitest";
import { assertDate, cycleForDate, cycleForMonth, generateCycles, localDate, paydayForMonth, shiftDate } from "./cycleEngine";

describe("payday cycles", () => {
  it.each([
    ["2024-02", 31, "2024-02-29"], ["2025-02", 31, "2025-02-28"],
    ["2025-04", 31, "2025-04-30"], ["2025-01", 31, "2025-01-31"],
  ])("clamps day %s/%s to %s", (month, paydayDay, expected) => {
    expect(paydayForMonth(month, { paydayDay, weekendRule: "exact" })).toBe(expected);
  });

  it.each([
    ["2025-03", 1, "2025-02-28", "2025-03-03"],
    ["2025-06", 1, "2025-05-30", "2025-06-02"],
    ["2025-08", 31, "2025-08-29", "2025-09-01"],
    ["2026-02", 31, "2026-02-27", "2026-03-02"],
    ["2025-09", 5, "2025-09-05", "2025-09-05"],
  ])("shifts clamped weekend paydays for %s day %s", (month, paydayDay, friday, monday) => {
    expect(paydayForMonth(month, { paydayDay, weekendRule: "previous_friday" })).toBe(friday);
    expect(paydayForMonth(month, { paydayDay, weekendRule: "next_monday" })).toBe(monday);
  });

  it("uses inclusive ranges even when the next nominal month's payday moves earlier", () => {
    const settings = { paydayDay: 1, weekendRule: "previous_friday" } as const;
    expect(cycleForDate("2025-02-27", settings).nominalMonth).toBe("2025-02");
    expect(cycleForDate("2025-02-28", settings).nominalMonth).toBe("2025-03");
    expect(cycleForDate("2025-02-28", settings)).toEqual({
      nominalMonth: "2025-03", startDate: "2025-02-28", endDate: "2025-03-31",
    });
  });

  it("can assign the first days of a month to a cycle whose nominal payday was two months earlier", () => {
    const settings = { paydayDay: 31, weekendRule: "next_monday" } as const;
    expect(cycleForDate("2025-09-01", settings).nominalMonth).toBe("2025-08");
    expect(cycleForDate("2025-06-01", settings).nominalMonth).toBe("2025-04");
  });

  it("generates continuous cycles across New Year", () => {
    const settings = { paydayDay: 25, weekendRule: "exact" } as const;
    const cycles = generateCycles("2025-11", "2026-02", settings);
    expect(cycles.map(({ nominalMonth }) => nominalMonth)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(cycles.slice(1).map(({ startDate }) => startDate)).toEqual(cycles.slice(0, -1).map(({ endDate }) => shiftDate(endDate, 1)));
    expect(cycleForMonth("2025-12", settings).endDate).toBe("2026-01-24");
  });

  it("rejects invalid cycle settings and dates", () => {
    expect(() => paydayForMonth("2025-01", { paydayDay: 0, weekendRule: "exact" })).toThrow();
    expect(() => paydayForMonth("2025-01", { paydayDay: 31.5, weekendRule: "exact" })).toThrow();
    expect(() => paydayForMonth("2025-13", { paydayDay: 25, weekendRule: "exact" })).toThrow();
    expect(() => assertDate("2025-02-29")).toThrow();
    expect(() => assertDate("2025-2-01")).toThrow();
    expect(localDate("Asia/Tokyo", new Date("2025-01-24T23:30Z"))).toBe("2025-01-25");
  });
});
