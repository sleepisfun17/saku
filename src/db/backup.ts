import { assertDate, holidayCountries, holidayRules, localDate, weekendRules } from "../domain/cycleEngine";
import { isDateFormat } from "../domain/dateFormat";
import type { BudgetDatabase } from ".";
import { saveSafetyBackup } from "./safetyBackup";
import { userError } from "../i18n/errors";

export const backupSizeLimit = 128 * 1024 * 1024;
const format = "saku-budget";
const version = 1;
const identifier = (value: string) => `"${value.replaceAll('"', '""')}"`;
type Cell = string | number | null;
type Column = { name: string; type: string; notnull: number; dflt_value: string | null };
// Backups made before the schema number was recorded come from migration 15 or earlier.
const unrecordedSchema = 15;
// Every backup ever made has these tables, so one without them is damaged. Don't add new tables here:
// a table missing from this list is restored as empty when the backup is older than the table.
const originalTables = new Set(["account_reconciliations", "accounts", "actual_allocation_references", "actual_allocations",
  "budget_allocations", "categories", "category_groups", "category_rule_history", "category_rules", "contacts", "cycle_settings",
  "pay_cycles", "payee_rules", "payees", "planned_cash_entries", "recurring_cash_entries", "recurring_cash_resolutions",
  "sidebar_account_groups", "statement_matches", "transactions", "utang_account_links", "utang_payments", "utang_records"]);
// Defaults for columns added before the schema number was recorded. Later columns use their database default.
const legacyColumns = new Map<string, Record<string, Cell>>([
  ["cycle_settings", { holiday_country: "manual", public_holidays: "[]", date_format: "yyyy/MM/dd", settings_reviewed: 0, setup_dismissed: 0 }],
  ["actual_allocations", { source_carryover: null }],
  ["categories", { actual_rollover_through_cycle_id: null }],
  ["planned_cash_entries", { due_date_end: null }],
  ["recurring_cash_entries", { window_days: 0, business_day_rule: "exact" }],
  ["category_rules", { funding_repeat_months: null }],
  ["category_rule_history", { funding_repeat_months: null }],
]);

function schema({ sqlite }: BudgetDatabase) {
  const tables = sqlite.prepare("select name from sqlite_schema where type = 'table' and name not glob 'sqlite_*' and name <> '__drizzle_migrations' order by name")
    .pluck().all() as string[];
  return tables.map((name) => ({ name, columns: sqlite.pragma(`table_info(${identifier(name)})`) as Column[] }));
}

/** The number of migrations applied, which orders database layouts from oldest to newest. */
function schemaNumber({ sqlite }: BudgetDatabase) {
  const tracked = sqlite.prepare("select 1 from sqlite_schema where type = 'table' and name = '__drizzle_migrations'").get();
  return tracked ? sqlite.prepare("select count(*) from __drizzle_migrations").pluck().get() as number : undefined;
}

export function exportBudgetBackup(database: BudgetDatabase) {
  const { sqlite } = database;
  return sqlite.transaction(() => {
    const tables = Object.fromEntries(schema(database).map(({ name }) => [name, sqlite.prepare(`select * from ${identifier(name)}`).all()]));
    return JSON.stringify({ format, version, schema: schemaNumber(database), tables });
  })();
}

function validateSettings(row: Record<string, unknown>) {
  if (row.id !== 1 || typeof row.payday_day !== "number" || !Number.isInteger(row.payday_day) ||
    row.payday_day < 1 || row.payday_day > 31 || !weekendRules.some((rule) => rule === row.weekend_rule) ||
    ![0, 1, 2].some((precision) => precision === row.currency_decimals) || !isDateFormat(row.date_format)) {
    throw userError("errors.backup.invalidSettings");
  }
  const invalidTimeZone = () => userError("errors.backup.invalidTimeZone");
  if (typeof row.time_zone !== "string") throw invalidTimeZone();
  try { localDate(row.time_zone); } catch { throw invalidTimeZone(); }

  const invalidHolidays = () => userError("errors.backup.invalidHolidays");
  if (typeof row.holidays !== "string" || typeof row.public_holidays !== "string" ||
    !holidayRules.some((rule) => rule === row.holiday_rule) || !holidayCountries.some((country) => country === row.holiday_country)) {
    throw invalidHolidays();
  }
  let holidays: unknown;
  let publicHolidays: unknown;
  try {
    holidays = JSON.parse(row.holidays);
    publicHolidays = JSON.parse(row.public_holidays);
  } catch { throw invalidHolidays(); }
  if (!Array.isArray(holidays) || !Array.isArray(publicHolidays) || (row.holiday_country === "manual") !== (publicHolidays.length === 0)) {
    throw invalidHolidays();
  }
  for (const date of [...holidays, ...publicHolidays]) {
    if (typeof date !== "string") throw invalidHolidays();
    assertDate(date);
  }
}

/** What the database itself would store for each column that can be left out. */
function columnDefaults({ sqlite }: BudgetDatabase, columns: Column[]) {
  return Object.fromEntries(columns.filter(({ notnull, dflt_value }) => dflt_value !== null || !notnull)
    .map(({ name, dflt_value }) => [name, dflt_value === null ? null : sqlite.prepare(`select ${dflt_value}`).pluck().get() as Cell]));
}

function readBackup(database: BudgetDatabase, source: string) {
  const invalid = () => userError("errors.backup.invalid");
  let parsed: { format?: unknown; version?: unknown; schema?: unknown; tables?: Record<string, unknown> };
  try { parsed = JSON.parse(source); } catch { throw invalid(); }
  if (!parsed || parsed.format !== format || parsed.version !== version || !parsed.tables || typeof parsed.tables !== "object") throw invalid();
  const layout = schema(database);
  const backupSchema = parsed.schema === undefined ? unrecordedSchema : parsed.schema;
  if (typeof backupSchema !== "number" || !Number.isSafeInteger(backupSchema) || backupSchema < 1) throw invalid();
  const currentSchema = schemaNumber(database) ?? unrecordedSchema;
  if (backupSchema > currentSchema) throw userError("errors.backup.newer");
  const older = backupSchema < currentSchema;
  const known = new Set(layout.map(({ name }) => name));
  if (Object.keys(parsed.tables).some((name) => !known.has(name))) throw invalid();
  return layout.map(({ name, columns }) => {
    const rows = parsed.tables![name] ?? (older && !originalTables.has(name) ? [] : undefined);
    if (!Array.isArray(rows)) throw invalid();
    if (name === "cycle_settings" && rows.length !== 1) throw userError("errors.backup.oneSettingsRow");
    const legacy = legacyColumns.get(name);
    // A budget that already has accounts was set up before the checklist existed.
    const legacyDefaults: Record<string, Cell> | undefined = legacy && name === "cycle_settings"
      ? { ...legacy, settings_reviewed: Array.isArray(parsed.tables!.accounts) && parsed.tables!.accounts.length > 0 ? 1 : 0 }
      : legacy;
    const defaults: Record<string, Cell> = { ...(older ? columnDefaults(database, columns) : {}), ...legacyDefaults };
    const legacyKeys = Object.keys(defaults);
    const values = rows.map((input: Record<string, unknown> | null) => {
      if (!input || typeof input !== "object" || Array.isArray(input)) throw invalid();
      const missing = legacyKeys.filter((key) => !Object.hasOwn(input, key));
      const row = missing.length > 0 && Object.keys(input).length + missing.length === columns.length
        ? { ...Object.fromEntries(missing.map((key) => [key, defaults[key]])), ...input }
        : input;
      if (Object.keys(row).length !== columns.length) throw invalid();
      const cells = columns.map(({ name: key, type, notnull }) => {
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
      if (name === "cycle_settings") validateSettings(row);
      return cells;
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
  const backupPath = saveSafetyBackup(database, "pre-restore", exportBudgetBackup(database));
  sqlite.transaction(() => {
    sqlite.pragma("defer_foreign_keys = ON");
    for (const { name } of tables) sqlite.prepare(`delete from ${identifier(name)}`).run();
    for (const { name, columns, values } of tables) {
      const keys = columns.map(identifier).join(", ");
      const params = columns.map(() => "?").join(", ");
      const insert = sqlite.prepare(`insert into ${identifier(name)} (${keys}) values (${params})`);
      for (const row of values) insert.run(...(row as Cell[]));
    }
    if ((sqlite.pragma("foreign_key_check") as unknown[]).length) throw userError("errors.backup.brokenLinks");
  }).immediate();
  return { backupPath };
}
