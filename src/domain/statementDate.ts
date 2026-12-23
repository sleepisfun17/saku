import type { DateFormat } from "./dateFormat";
import { assertDate } from "./cycleEngine";
import { userError } from "../i18n/errors";

type DayOrder = "dayFirst" | "monthFirst";

const monthNames = [["jan"], ["feb", "peb"], ["mar"], ["apr"], ["may", "mei"], ["jun"], ["jul"], ["aug", "agu", "ags"], ["sep"], ["oct", "okt"], ["nov"], ["dec", "des"]];
const monthNumber = (name: string) => monthNames.findIndex((names) => names.includes(name.slice(0, 3).toLowerCase())) + 1;

// 2026-11-24, 2026/11/24, 2026.11.24, 2026年11月24日
const yearFirst = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/;
const yearLast = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4})$/;

const plain = (raw: string) => raw.normalize("NFKC").trim().replace(/(?:\s+|(?<=\d)T)\d{1,2}[:.]\d{2}.*$/i, "").trim();
const build = (year: string, month: string | number, day: string) => assertDate(`${year}-${String(month).padStart(2, "0")}-${day.padStart(2, "0")}`);

/**
 * Decides whether 05/12/2026 means 5 December or May 12, looking at the whole file. One date with a part above 12
 * settles it for every row. Otherwise the display format from Settings decides, and without a clear one Saku refuses to guess.
 */
export function statementDateReader(values: readonly string[], format: DateFormat | undefined, dayFirstCurrency: boolean) {
  const numeric = values.map((value) => yearLast.exec(plain(value))).filter((match) => match !== null);
  const dayFirst = numeric.some(([, first, separator]) => separator === "." || Number(first) > 12);
  const monthFirst = numeric.some(([, , separator, second]) => separator !== "." && Number(second) > 12);
  const order: DayOrder | undefined = dayFirst !== monthFirst ? (dayFirst ? "dayFirst" : "monthFirst")
    : dayFirst ? undefined
    : format === "dd/MM/yyyy" ? "dayFirst"
    : format === "MM/dd/yyyy" ? "monthFirst"
    : dayFirstCurrency ? "dayFirst" : undefined;

  return (raw: string) => {
    const value = plain(raw);
    const iso = yearFirst.exec(value) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(value);
    if (iso) return build(iso[1], iso[2], iso[3]);
    const numbers = yearLast.exec(value);
    if (numbers) {
      if (!order) throw userError("errors.statement.csvDateOrder", { date: value });
      return order === "dayFirst" ? build(numbers[4], numbers[3], numbers[1]) : build(numbers[4], numbers[1], numbers[3]);
    }
    // 24 Nov 2026, 24-November-2026
    const dayName = /^(\d{1,2})[\s-]+(\p{L}{3,})\.?,?[\s-]+(\d{4})$/u.exec(value);
    if (dayName && monthNumber(dayName[2])) return build(dayName[3], monthNumber(dayName[2]), dayName[1]);
    // Nov 24, 2026
    const nameDay = /^(\p{L}{3,})\.?\s+(\d{1,2}),?\s+(\d{4})$/u.exec(value);
    if (nameDay && monthNumber(nameDay[1])) return build(nameDay[3], monthNumber(nameDay[1]), nameDay[2]);
    return assertDate(value);
  };
}
