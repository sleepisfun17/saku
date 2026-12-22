import { assertDate, type CycleSettings, type HolidayCountry } from "./cycleEngine";
import { includedJapanHolidays } from "./japanHolidays";
import { userError } from "../i18n/errors";

const cabinetOfficeCsv = "https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv";

// National holidays from the Indonesian three-minister decrees. Add employer closures separately.
// https://jdih.kemnaker.go.id/asset/data_puu/2025kb002.pdf
// https://data-jdih.menpan.go.id/dokumen/2026skb002.pdf
const indonesia = {
  2026: "01-01 01-16 02-17 03-19 03-21 03-22 04-03 04-05 05-01 05-14 05-27 05-31 06-01 06-16 08-17 08-25 12-25",
  2027: "01-01 01-05 02-06 03-08 03-10 03-11 03-26 03-28 05-01 05-06 05-17 05-20 06-01 06-06 08-15 08-17 12-25 12-26",
};

export function missingPublicHolidayYear(settings: Pick<CycleSettings, "holidayRule" | "publicHolidays"> & { holidayCountry: HolidayCountry },
  date: string) {
  if (settings.holidayCountry === "manual" || !settings.holidayRule || settings.holidayRule === "exact") return null;
  const year = date.slice(0, 4);
  return settings.publicHolidays?.some((holiday) => holiday.startsWith(`${year}-`)) ? null : year;
}

/** Indonesia's dates ship with Saku, so every save picks up newly added years. Japan's need a download. */
export function shouldLoadHolidays(country: HolidayCountry, saved: { holidayCountry: HolidayCountry; publicHolidays: readonly string[] },
  refresh: boolean) {
  return country !== saved.holidayCountry || country === "ID" || (country === "JP" && (refresh || !saved.publicHolidays.length));
}

export function parseJapanHolidayCsv(bytes: Uint8Array): string[] {
  const utf8 = new TextDecoder().decode(bytes);
  const text = utf8.split("\n", 1)[0].includes("国民の祝日") ? utf8 : new TextDecoder("shift_jis").decode(bytes);
  const [header, ...rows] = text.trim().split(/\r?\n/);
  if (!header.includes("国民の祝日") || !rows.length) throw userError("errors.settings.japanUnexpected");
  return [...new Set(rows.filter((row) => row.trim()).map((row) => {
    const date = /^"?(\d{4})\/(\d{1,2})\/(\d{1,2})"?,/.exec(row.trim());
    if (!date) throw userError("errors.settings.japanInvalidDate");
    const [, year, month, day] = date;
    return assertDate(`${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`);
  }))].sort();
}

export async function loadPublicHolidays(country: HolidayCountry, { request = fetch, cachedJapanDates = [] }: {
  request?: typeof fetch; cachedJapanDates?: readonly string[];
} = {}): Promise<{ dates: string[]; usedOfflineJapanCalendar?: boolean }> {
  if (country === "manual") return { dates: [] };
  if (country === "ID") return { dates: Object.entries(indonesia).flatMap(([year, dates]) => dates.split(" ").map((date) => `${year}-${date}`)) };
  try {
    const response = await request(cabinetOfficeCsv, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("Calendar unavailable");
    return { dates: parseJapanHolidayCsv(new Uint8Array(await response.arrayBuffer())) };
  } catch {
    // Use the saved Cabinet Office dates for years already loaded. The snapshot fills in missing years.
    const cachedYears = new Set(cachedJapanDates.map((date) => date.slice(0, 4)));
    const dates = [...cachedJapanDates, ...includedJapanHolidays.filter((date) => !cachedYears.has(date.slice(0, 4)))].sort();
    return { dates, usedOfflineJapanCalendar: true };
  }
}
