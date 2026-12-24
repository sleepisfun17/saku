import { describe, expect, it } from "vitest";
import { recurrenceDates } from "./recurrence";

describe("recurring schedules", () => {
  it("repeats yearly on the start date's month and day, clamping Feb 29", () => {
    expect(recurrenceDates({ startDate: "2024-02-29", endDate: null, interval: "yearly" }, "2027-12-31"))
      .toEqual(["2024-02-29", "2025-02-28", "2026-02-28", "2027-02-28"]);
    expect(recurrenceDates({ startDate: "2026-04-01", endDate: "2028-03-31", interval: "yearly" }, "2030-12-31"))
      .toEqual(["2026-04-01", "2027-04-01"]);
  });

  it("moves a yearly date off weekends with the business day rule", () => {
    // 2026-02-28 is a Saturday.
    expect(recurrenceDates({ startDate: "2025-02-28", endDate: null, interval: "yearly", businessDayRule: "next_business_day" }, "2026-12-31"))
      .toEqual(["2025-02-28", "2026-03-02"]);
  });

  it("includes a date the business day rule pulls back into the last month", () => {
    // 2026-08-01 is a Saturday, so that occurrence is due on Friday 2026-07-31.
    const rule = { startDate: "2026-06-01", endDate: null, interval: "monthly", businessDayRule: "previous_business_day" } as const;
    expect(recurrenceDates(rule, "2026-07-31")).toEqual(["2026-06-01", "2026-07-01", "2026-07-31"]);
    expect(recurrenceDates(rule, "2026-07-30")).toEqual(["2026-06-01", "2026-07-01"]);
    expect(recurrenceDates({ ...rule, endDate: "2026-07-31" }, "2026-12-31")).toEqual(["2026-06-01", "2026-07-01"]);
    expect(recurrenceDates({ ...rule, startDate: "2025-08-01", interval: "yearly" }, "2026-07-31")).toEqual(["2025-08-01", "2026-07-31"]);
  });

  it("repeats every two months from the start month, counting from the last day", () => {
    const rule = { startDate: "2027-01-31", endDate: null, interval: "bimonthly", businessDayRule: "next_business_day" } as const;
    // 2027-01-31 is a Sunday and 2027-07-31 a Saturday.
    expect(recurrenceDates(rule, "2027-10-31")).toEqual(["2027-02-01", "2027-03-31", "2027-05-31", "2027-08-02", "2027-09-30"]);
    expect(recurrenceDates({ startDate: "2026-12-15", endDate: "2027-04-14", interval: "bimonthly" }, "2027-12-31"))
      .toEqual(["2026-12-15", "2027-02-15"]);
  });

  it("still repeats monthly", () => {
    expect(recurrenceDates({ startDate: "2026-01-31", endDate: null, interval: "monthly" }, "2026-03-31"))
      .toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
  });
});
