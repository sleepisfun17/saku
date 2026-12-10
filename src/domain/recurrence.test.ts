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

  it("still repeats monthly", () => {
    expect(recurrenceDates({ startDate: "2026-01-31", endDate: null, interval: "monthly" }, "2026-03-31"))
      .toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
  });
});
