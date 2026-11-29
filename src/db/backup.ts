import { assertDate, holidayCountries, holidayRules } from "../domain/cycleEngine";
import { readSettings, type BudgetDatabase } from ".";

export const backupSizeLimit = 128 * 1024 * 1024;
const format = "saku-budget";
const version = 1;
const identifier = (value: string) => `"${value.replaceAll('"', '""')}"`;
type Cell = string | number | null;
type Column = { name: string; type: string; notnull: number };

function schema({ sqlite }: BudgetDatabase) {
  const tables = sqlite.prepare("select name from sqlite_schema where type = 'table' and name not glob 'sqlite_*' and name <> '__drizzle_migrations' order by name")
    .pluck().all() as string[];
  return tables.map((name) => ({ name, columns: sqlite.pragma(`table_info(${identifier(name)})`) as Column[] }));
}

export function exportBudgetBackup(database: BudgetDatabase) {
  const { sqlite } = database;
  return sqlite.transaction(() => {
    const tables = Object.fromEntries(schema(database).map(({ name }) => [name, sqlite.prepare(`select * from ${identifier(name)}`).all()]));
    return JSON.stringify({ format, version, tables });
  })();
}

function readBackup(database: BudgetDatabase, source: string) {
  const invalid = () => new RangeError("The backup is invalid or belongs to an incompatible version of Saku.");
  let parsed: { format?: unknown; version?: unknown; tables?: Record<string, unknown> };
  try { parsed = JSON.parse(source); } catch { throw invalid(); }
  if (!parsed || parsed.format !== format || parsed.version !== version || !parsed.tables || typeof parsed.tables !== "object") throw invalid();
  const layout = schema(database);
  if (Object.keys(parsed.tables).length !== layout.length) throw invalid();
  return layout.map(({ name, columns }) => {
    const rows = parsed.tables![name];
    if (!Array.isArray(rows)) throw invalid();
    const values = rows.map((input: Record<string, unknown> | null) => {
      if (!input || typeof input !== "object" || Array.isArray(input)) throw invalid();
      const row = name === "cycle_settings" && Object.keys(input).length === columns.length - 2 &&
        !Object.hasOwn(input, "holiday_country") && !Object.hasOwn(input, "public_holidays")
        ? { ...input, holiday_country: "manual", public_holidays: "[]" } : input;
      if (Object.keys(row).length !== columns.length) throw invalid();
      return columns.map(({ name: key, type, notnull }) => {
        if (!Object.hasOwn(row, key)) throw invalid();
        const value = row[key];
        if (value === null && !notnull) return value;
        if (type === "TEXT" && typeof value === "string") {
          if (key === "date" || key.endsWith("_date") || key === "ending_before") assertDate(value);
          if (key === "nominal_month") assertDate(`${value}-01`);
          return value;
        }
        if (type === "INTEGER" && typeof value === "number" && Number.isSafeInteger(value)) return value;
        if (type === "REAL" && typeof value === "number" && Number.isFinite(value)) return value;
        throw invalid();
      });
    });
    return { name, columns: columns.map((column) => column.name), values };
  });
}

export function previewBudgetBackup(database: BudgetDatabase, source: string) {
  const tables = readBackup(database, source);
  return Object.fromEntries(tables.map(({ name, values }) => [name, values.length]));
}

export function restoreBudgetBackup(database: BudgetDatabase, source: string) {
  const { sqlite } = database;
  const tables = readBackup(database, source);
  return sqlite.transaction(() => {
    sqlite.pragma("defer_foreign_keys = ON");
    for (const { name } of tables) sqlite.prepare(`delete from ${identifier(name)}`).run();
    for (const { name, columns, values } of tables) {
      const keys = columns.map(identifier).join(", ");
      const params = columns.map(() => "?").join(", ");
      const insert = sqlite.prepare(`insert into ${identifier(name)} (${keys}) values (${params})`);
      for (const row of values) insert.run(...(row as Cell[]));
    }
    if ((sqlite.pragma("foreign_key_check") as unknown[]).length) throw new RangeError("The backup contains broken account, category, or transaction links.");
    const settings = readSettings(database);
    if (!Array.isArray(settings.holidays) || !Array.isArray(settings.publicHolidays) || !holidayRules.includes(settings.holidayRule) ||
      !holidayCountries.includes(settings.holidayCountry) || (settings.holidayCountry === "manual") !== (settings.publicHolidays.length === 0)) {
      throw new RangeError("The backup contains invalid holiday settings.");
    }
    [...settings.holidays, ...settings.publicHolidays].forEach(assertDate);
  }).immediate();
}
