import { assertDate } from "./cycleEngine";

export const dateFormats = ["yyyy/MM/dd", "yyyy-MM-dd", "yyyyMMdd", "dd/MM/yyyy", "MM/dd/yyyy", "locale"] as const;
export type DateFormat = (typeof dateFormats)[number];
export const defaultDateFormat = "yyyy/MM/dd" satisfies DateFormat;
type FormatLocale = "en" | "id";
type Field = "y" | "M" | "d";

const layouts: Record<Exclude<DateFormat, "locale">, { order: readonly [Field, Field, Field]; separator: string }> = {
  "yyyy/MM/dd": { order: ["y", "M", "d"], separator: "/" },
  "yyyy-MM-dd": { order: ["y", "M", "d"], separator: "-" },
  "yyyyMMdd": { order: ["y", "M", "d"], separator: "" },
  "dd/MM/yyyy": { order: ["d", "M", "y"], separator: "/" },
  "MM/dd/yyyy": { order: ["M", "d", "y"], separator: "/" },
};

export function isDateFormat(value: unknown): value is DateFormat {
  return dateFormats.some((format) => format === value);
}

const localeTag = (locale: FormatLocale) => (locale === "id" ? "id-ID" : "en-US");

export function formatDate(iso: string, format: DateFormat = defaultDateFormat,
  { withYear = true, locale = "en" }: { withYear?: boolean; locale?: FormatLocale } = {}): string {
  const [year, month, day] = iso.split("-");
  if (format === "locale") {
    return new Intl.DateTimeFormat(localeTag(locale), { timeZone: "UTC", month: "short", day: "numeric", ...(withYear && { year: "numeric" }) })
      .format(new Date(`${iso}T00:00:00Z`));
  }
  const { order, separator } = layouts[format];
  const values = { y: year, M: month, d: day };
  return order.filter((field) => withYear || field !== "y").map((field) => values[field]).join(separator);
}

/** Formats a range, naming a shared year once at the outer edge: 2027/01/25 – 02/24, or 25/01 – 24/02/2027. */
export function formatDateRange(start: string, end: string, format: DateFormat = defaultDateFormat, locale: FormatLocale = "en"): string {
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  const yearFirst = format !== "locale" && layouts[format].order[0] === "y";
  return `${formatDate(start, format, { withYear: !sameYear || yearFirst, locale })} – ${formatDate(end, format, { withYear: !sameYear || !yearFirst, locale })}`;
}

export function formatMonth(nominalMonth: string, format: DateFormat = defaultDateFormat, locale: FormatLocale = "en"): string {
  if (format === "locale") {
    return new Intl.DateTimeFormat(localeTag(locale), { timeZone: "UTC", month: "long", year: "numeric" })
      .format(new Date(`${nominalMonth}-01T00:00:00Z`));
  }
  const [year, month] = nominalMonth.split("-");
  const { order, separator } = layouts[format];
  return order.filter((field) => field !== "d").map((field) => (field === "y" ? year : month)).join(separator);
}

/** Parses typed text in the given format (or digits only, or ISO) to an ISO date, or null when invalid. */
export function parseDateInput(text: string, format: DateFormat = defaultDateFormat): string | null {
  const value = text.replace(/\s+/g, "");
  if (!value) return null;
  const order = layouts[format === "locale" ? defaultDateFormat : format].order;
  let parts: string[];
  if (/^\d{8}$/.test(value)) {
    const lengths = order.map((field) => (field === "y" ? 4 : 2));
    parts = [];
    let offset = 0;
    for (const length of lengths) { parts.push(value.slice(offset, offset + length)); offset += length; }
  } else {
    parts = value.split(/[/\-.]/);
    if (parts.length !== 3 || parts.some((part) => !/^\d+$/.test(part))) return null;
  }
  const isIso = parts[0].length === 4 && parts[1].length <= 2 && parts[2].length <= 2;
  const fields = isIso && order[0] !== "y" && !/^\d{8}$/.test(value) ? (["y", "M", "d"] as const) : order;
  const picked: Record<Field, string> = { y: "", M: "", d: "" };
  fields.forEach((field, index) => { picked[field] = parts[index]; });
  if (picked.y.length !== 4 || picked.M.length > 2 || picked.d.length > 2) return null;
  const candidate = `${picked.y}-${picked.M.padStart(2, "0")}-${picked.d.padStart(2, "0")}`;
  try { return assertDate(candidate); } catch { return null; }
}
