import { describe, expect, it, vi } from "vitest";
import { loadPublicHolidays, parseJapanHolidayCsv } from "./publicHolidays";

describe("public holiday calendars", () => {
  const csv = (rows: string) => new TextEncoder().encode(`国民の祝日・休日月日,国民の祝日・休日名称\r\n${rows}`);

  it("accepts the Cabinet Office date layout, including observed holidays and duplicate rows", () => {
    expect(parseJapanHolidayCsv(csv('2026/5/6,休日\r\n2026/1/1,元日\r\n"2026/5/6","休日"')))
      .toEqual(["2026-01-01", "2026-05-06"]);
    expect(() => parseJapanHolidayCsv(csv("2026/2/30,休日"))).toThrow(/Invalid date/);
  });

  it("uses the Cabinet Office data for Japan and reports a failed refresh", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(csv("2027/3/22,休日")))
      .mockResolvedValueOnce(new Response("Unavailable", { status: 503 }));
    await expect(loadPublicHolidays("JP", request)).resolves.toEqual(["2027-03-22"]);
    expect(request).toHaveBeenCalledWith(expect.stringContaining("cao.go.jp"), expect.objectContaining({ cache: "no-store" }));
    await expect(loadPublicHolidays("JP", request)).rejects.toThrow(/Cabinet Office/);
  });

  it("loads Indonesia’s published national dates without a network request", async () => {
    const request = vi.fn<typeof fetch>();
    const dates = await loadPublicHolidays("ID", request);
    expect(dates.filter((date) => date.startsWith("2026"))).toHaveLength(17);
    expect(dates.filter((date) => date.startsWith("2027"))).toHaveLength(18);
    expect(dates).toContain("2027-08-17");
    expect(dates).not.toContain("2027-12-24");
    await expect(loadPublicHolidays("manual", request)).resolves.toEqual([]);
    expect(request).not.toHaveBeenCalled();
  });
});
