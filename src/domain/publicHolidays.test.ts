import { describe, expect, it, vi } from "vitest";
import { loadPublicHolidays, missingPublicHolidayYear, parseJapanHolidayCsv, shouldLoadHolidays } from "./publicHolidays";

describe("public holiday calendars", () => {
  const csv = (rows: string) => new TextEncoder().encode(`国民の祝日・休日月日,国民の祝日・休日名称\r\n${rows}`);

  it("accepts the Cabinet Office date layout, including observed holidays and duplicate rows", () => {
    expect(parseJapanHolidayCsv(csv('2026/5/6,休日\r\n2026/1/1,元日\r\n"2026/5/6","休日"')))
      .toEqual(["2026-01-01", "2026-05-06"]);
    expect(() => parseJapanHolidayCsv(csv("2026/2/30,休日"))).toThrow(/Invalid date/);
  });

  it("prefers a successful Cabinet Office refresh to saved holiday dates", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(csv("2027/3/22,休日")));
    await expect(loadPublicHolidays("JP", { request, cachedJapanDates: ["2026-01-01"] })).resolves.toEqual({ dates: ["2027-03-22"] });
    expect(request).toHaveBeenCalledWith(expect.stringContaining("cao.go.jp"), expect.objectContaining({ cache: "no-store" }));
  });

  it.each([503, 200])("can set up Japan offline when the feed returns HTTP %i with an invalid body", async (status) => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response("Unavailable", { status }));
    const result = await loadPublicHolidays("JP", { request });
    expect(result.usedOfflineJapanCalendar).toBe(true);
    expect(result.dates[0]).toBe("1955-01-01");
    expect(result.dates.at(-1)).toBe("2027-11-23");
    expect(result.dates).toContain("2026-09-22");
    expect(result.dates).toContain("2027-03-22");
  });

  it("keeps saved dates when Japan’s feed cannot be reached and fills years absent from the cache", async () => {
    const request = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("fetch failed"));
    const result = await loadPublicHolidays("JP", { request, cachedJapanDates: ["2027-03-22", "2028-01-01"] });
    expect(result.usedOfflineJapanCalendar).toBe(true);
    expect(result.dates.filter((date) => date.startsWith("2027"))).toEqual(["2027-03-22"]);
    expect(result.dates).toContain("2026-05-06");
    expect(result.dates.at(-1)).toBe("2028-01-01");
  });

  it("loads Indonesia’s published national dates without a network request", async () => {
    const request = vi.fn<typeof fetch>();
    const { dates } = await loadPublicHolidays("ID", { request });
    expect(dates.filter((date) => date.startsWith("2026"))).toHaveLength(17);
    expect(dates.filter((date) => date.startsWith("2027"))).toHaveLength(18);
    expect(dates).toContain("2027-08-17");
    expect(dates).not.toContain("2027-12-24");
    await expect(loadPublicHolidays("manual", { request })).resolves.toEqual({ dates: [] });
    expect(request).not.toHaveBeenCalled();
  });

  it("reloads Indonesia on every save, and Japan only when asked or empty", () => {
    const saved = (holidayCountry: "ID" | "JP" | "manual", publicHolidays = ["2026-01-01"]) => ({ holidayCountry, publicHolidays });
    expect(shouldLoadHolidays("ID", saved("ID"), false)).toBe(true);
    expect(shouldLoadHolidays("JP", saved("JP"), false)).toBe(false);
    expect(shouldLoadHolidays("JP", saved("JP"), true)).toBe(true);
    expect(shouldLoadHolidays("JP", saved("JP", []), false)).toBe(true);
    expect(shouldLoadHolidays("JP", saved("ID"), false)).toBe(true);
    expect(shouldLoadHolidays("manual", saved("manual", []), false)).toBe(false);
  });

  it("only flags a forecast boundary year with no loaded holidays when public holiday shifts apply", () => {
    const settings = { holidayCountry: "ID", holidayRule: "next_business_day", publicHolidays: ["2027-12-26"] } as const;
    expect(missingPublicHolidayYear(settings, "2027-12-31")).toBeNull();
    expect(missingPublicHolidayYear(settings, "2028-01-01")).toBe("2028");
    expect(missingPublicHolidayYear({ ...settings, holidayCountry: "manual" }, "2028-01-01")).toBeNull();
    expect(missingPublicHolidayYear({ ...settings, holidayRule: "exact" }, "2028-01-01")).toBeNull();
    expect(missingPublicHolidayYear({ ...settings, holidayCountry: "JP", publicHolidays: ["2027-01-01", "2029-01-01"] }, "2028-01-01"))
      .toBe("2028");
  });
});
