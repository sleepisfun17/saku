import { describe, expect, it } from "vitest";
import { dateFormats, formatDate, formatDateRange, formatMonth, parseDateInput } from "./dateFormat";

describe("dateFormat", () => {
  it("formats every numeric format", () => {
    expect(formatDate("2026-12-08", "yyyy/MM/dd")).toBe("2026/12/08");
    expect(formatDate("2026-12-08", "yyyy-MM-dd")).toBe("2026-12-08");
    expect(formatDate("2026-12-08", "yyyyMMdd")).toBe("20261208");
    expect(formatDate("2026-12-08", "dd/MM/yyyy")).toBe("08/12/2026");
    expect(formatDate("2026-12-08", "MM/dd/yyyy")).toBe("12/08/2026");
  });
  it("keeps format order without the year", () => {
    expect(formatDate("2026-12-08", "yyyy/MM/dd", { withYear: false })).toBe("12/08");
    expect(formatDate("2026-12-08", "dd/MM/yyyy", { withYear: false })).toBe("08/12");
    expect(formatDate("2026-12-08", "yyyyMMdd", { withYear: false })).toBe("1208");
  });
  it("reproduces the Intl output for the locale format", () => {
    expect(formatDate("2026-12-08", "locale", { locale: "en" })).toBe("Dec 8, 2026");
    expect(formatDate("2026-12-08", "locale", { withYear: false, locale: "en" })).toBe("Dec 8");
    expect(formatDate("2026-12-08", "locale", { locale: "id" })).toBe("8 Des 2026");
    expect(formatMonth("2026-12", "locale", "en")).toBe("December 2026");
  });
  it("formats months", () => {
    expect(formatMonth("2026-12", "yyyy/MM/dd")).toBe("2026/12");
    expect(formatMonth("2026-12", "yyyyMMdd")).toBe("202612");
    expect(formatMonth("2026-12", "dd/MM/yyyy")).toBe("12/2026");
  });
  it("names a shared year once, on the side the format puts it", () => {
    expect(formatDateRange("2027-01-25", "2027-02-24")).toBe("2027/01/25 – 02/24");
    expect(formatDateRange("2027-01-25", "2027-02-24", "dd/MM/yyyy")).toBe("25/01 – 24/02/2027");
    expect(formatDateRange("2027-01-25", "2027-02-24", "locale")).toBe("Jan 25 – Feb 24, 2027");
  });

  it("names both years when they differ", () => {
    expect(formatDateRange("2026-12-25", "2027-01-24")).toBe("2026/12/25 – 2027/01/24");
    expect(formatDateRange("2026-12-25", "2027-01-24", "dd/MM/yyyy")).toBe("25/12/2026 – 24/01/2027");
  });
  it("round-trips every format", () => {
    for (const format of dateFormats) {
      if (format === "locale") continue;
      expect(parseDateInput(formatDate("2026-12-08", format), format)).toBe("2026-12-08");
      expect(parseDateInput(formatDate("2024-02-29", format), format)).toBe("2024-02-29");
    }
  });
  it("accepts digits only in the format's field order", () => {
    expect(parseDateInput("20261208", "yyyy/MM/dd")).toBe("2026-12-08");
    expect(parseDateInput("08122026", "dd/MM/yyyy")).toBe("2026-12-08");
    expect(parseDateInput("12082026", "MM/dd/yyyy")).toBe("2026-12-08");
    expect(parseDateInput("20261208", "locale")).toBe("2026-12-08");
  });
  it("accepts any separator, whitespace, short parts and ISO", () => {
    expect(parseDateInput(" 2026 . 12 . 08 ", "yyyy/MM/dd")).toBe("2026-12-08");
    expect(parseDateInput("2026/1/5", "yyyy/MM/dd")).toBe("2026-01-05");
    expect(parseDateInput("8-12-2026", "dd/MM/yyyy")).toBe("2026-12-08");
    expect(parseDateInput("2026-12-08", "dd/MM/yyyy")).toBe("2026-12-08");
  });
  it("rejects invalid input", () => {
    for (const bad of ["20260230", "2026/13/01", "2026/00/10", "", "abc", "2026/12", "202612", "2026/12/08/1", "26/12/08", "2023/02/29"]) {
      expect(parseDateInput(bad, "yyyy/MM/dd")).toBeNull();
    }
  });
});
