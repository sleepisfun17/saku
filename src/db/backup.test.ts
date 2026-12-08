import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { describe, expect, it } from "vitest";
import { openBudgetDatabase, readSettings } from ".";
import { exportBudgetBackup, previewBudgetBackup, restoreBudgetBackup } from "./backup";
import * as schema from "./schema";

function backupAtMigration(revision: number) {
  const sqlite = new Database(":memory:");
  try {
    sqlite.pragma("foreign_keys = ON");
    for (const { sql } of readMigrationFiles({ migrationsFolder: "drizzle" }).slice(0, revision + 1)) {
      for (const statement of sql) sqlite.exec(statement);
    }
    sqlite.exec(`
      insert into cycle_settings (id, time_zone, holidays) values (1, 'Asia/Tokyo', '["2026-12-25"]');
      insert into pay_cycles (id, nominal_month, start_date, end_date) values (7, '2026-11', '2026-11-25', '2026-12-24');
      insert into category_groups (id, name) values ('home', 'Home');
      insert into categories (id, group_id, name) values ('food', 'home', 'Food');
      insert into actual_allocations (external_id, cycle_id, category_id, amount) values ('a', 7, 'food', 4500);
    `);
    if (revision >= 8) {
      sqlite.exec(`update cycle_settings set holiday_country = 'JP', public_holidays = '["2026-11-23"]'`);
    }
    if (revision >= 9) {
      sqlite.exec("update categories set actual_rollover_through_cycle_id = 7; update actual_allocations set source_carryover = 1;");
    }
    return exportBudgetBackup({ sqlite, db: drizzle(sqlite, { schema }) });
  } finally { sqlite.close(); }
}

describe("Saku v1 backup settings and historical layouts", () => {
  it.each([7, 8, 9])("previews and restores a populated backup from migration %i", (revision) => {
    const database = openBudgetDatabase(":memory:");
    try {
      const source = backupAtMigration(revision);
      expect(JSON.parse(source)).toMatchObject({ format: "saku-budget", version: 1 });
      expect(previewBudgetBackup(database, source)).toMatchObject({ categories: 1, actual_allocations: 1 });
      restoreBudgetBackup(database, source);
      expect(readSettings(database)).toMatchObject({ timeZone: "Asia/Tokyo", holidays: ["2026-12-25"],
        holidayCountry: revision >= 8 ? "JP" : "manual", publicHolidays: revision >= 8 ? ["2026-11-23"] : [], dateFormat: "yyyy/MM/dd" });
      expect(database.db.select().from(schema.categories).get()).toMatchObject({ id: "food",
        actualRolloverThroughCycleId: revision >= 9 ? 7 : null });
      expect(database.db.select().from(schema.actualAllocations).get()).toMatchObject({ cycleId: 7,
        categoryId: "food", amount: 4500, sourceCarryover: revision >= 9 ? true : null });
      expect(JSON.parse(exportBudgetBackup(database)).version).toBe(1);
    } finally { database.sqlite.close(); }
  });

  it.each([
    ["invalid time zone", { time_zone: "Unknown/Nowhere" }, /time zone/],
    ["invalid holiday data", { holidays: "[42]" }, /holiday settings/],
    ["invalid payday", { payday_day: 32 }, /pay cycle/],
    ["invalid date format", { date_format: "dd.mm.yy" }, /pay cycle/],
  ] as const)("rejects %s in preview and before replacing data", (_, settings, message) => {
    const database = openBudgetDatabase(":memory:");
    try {
      database.db.insert(schema.accounts).values({ id: "original", name: "Original", type: "cash" }).run();
      const baseline = exportBudgetBackup(database);
      const backup = JSON.parse(backupAtMigration(9));
      Object.assign(backup.tables.cycle_settings[0], settings);
      const source = JSON.stringify(backup);
      expect(() => previewBudgetBackup(database, source)).toThrow(message);
      expect(() => restoreBudgetBackup(database, source)).toThrow(message);
      expect(exportBudgetBackup(database)).toBe(baseline);
    } finally { database.sqlite.close(); }
  });

  it("treats an older backup with accounts as already set up, and one without as new", () => {
    for (const withAccount of [true, false]) {
      const database = openBudgetDatabase(":memory:");
      try {
        const backup = JSON.parse(backupAtMigration(12)); // before the setup flags existed
        const columns = (database.sqlite.pragma("table_info(accounts)") as { name: string }[]).map(({ name }) => name);
        if (withAccount) {
          backup.tables.accounts = [Object.fromEntries(columns.map((column) => [column,
            column === "id" ? "wallet" : column === "name" ? "Wallet" : column === "type" ? "cash" : column === "on_budget" ? 1 : column === "closed" ? 0 : column === "sort_order" ? 0 : null]))];
        }
        const source = JSON.stringify(backup);
        previewBudgetBackup(database, source);
        restoreBudgetBackup(database, source);
        expect(readSettings(database)).toMatchObject({ settingsReviewed: withAccount, setupDismissed: false });
      } finally { database.sqlite.close(); }
    }
  });

  it("migration 0013 marks existing budgets with accounts as already set up", () => {
    for (const withAccount of [true, false]) {
      const sqlite = new Database(":memory:");
      try {
        const migrations = readMigrationFiles({ migrationsFolder: "drizzle" });
        for (const { sql } of migrations.slice(0, 13)) for (const statement of sql) sqlite.exec(statement);
        sqlite.exec("insert into cycle_settings (id) values (1)");
        if (withAccount) sqlite.exec("insert into accounts (id, name, type) values ('a', 'Wallet', 'cash')");
        for (const statement of migrations[13].sql) sqlite.exec(statement);
        expect(sqlite.prepare("select settings_reviewed, setup_dismissed from cycle_settings").get())
          .toEqual({ settings_reviewed: withAccount ? 1 : 0, setup_dismissed: 0 });
      } finally { sqlite.close(); }
    }
  });

  it("rejects a missing settings row in preview", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      const backup = JSON.parse(exportBudgetBackup(database));
      backup.tables.cycle_settings = [];
      expect(() => previewBudgetBackup(database, JSON.stringify(backup))).toThrow(/one budget settings row/);
    } finally { database.sqlite.close(); }
  });

  it("defaults the date format and round-trips a chosen one", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      expect(readSettings(database).dateFormat).toBe("yyyy/MM/dd");
      database.sqlite.exec("update cycle_settings set date_format = 'dd/MM/yyyy'");
      const source = exportBudgetBackup(database);
      expect(JSON.parse(source).tables.cycle_settings[0].date_format).toBe("dd/MM/yyyy");
      database.sqlite.exec("update cycle_settings set date_format = 'locale'");
      restoreBudgetBackup(database, source);
      expect(readSettings(database).dateFormat).toBe("dd/MM/yyyy");
    } finally { database.sqlite.close(); }
  });

  it("migration 0012 keeps existing settings and adds the default date format", () => {
    const sqlite = new Database(":memory:");
    try {
      const migrations = readMigrationFiles({ migrationsFolder: "drizzle" });
      const apply = (from: number, to: number) => {
        for (const { sql } of migrations.slice(from, to)) for (const statement of sql) sqlite.exec(statement);
      };
      apply(0, 12);
      sqlite.exec("insert into cycle_settings (id) values (1)");
      sqlite.exec(`update cycle_settings set payday_day = 10, weekend_rule = 'next_monday', currency_symbol = 'Rp',
        currency_decimals = 2, time_zone = 'Asia/Jakarta', holiday_rule = 'next_business_day', holidays = '["2026-12-25"]',
        holiday_country = 'JP', public_holidays = '["2026-11-23"]'`);
      const before = sqlite.prepare("select * from cycle_settings").get() as Record<string, unknown>;
      expect(before.date_format).toBeUndefined();
      apply(12, 13);
      expect(sqlite.prepare("select * from cycle_settings").get()).toEqual({ ...before, date_format: "yyyy/MM/dd" });
      expect(() => sqlite.exec("update cycle_settings set date_format = 'bogus'")).toThrow();
    } finally { sqlite.close(); }
  });
});
