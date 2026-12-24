import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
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

  const seedRulesAndSchedules = (sqlite: Database.Database) => sqlite.exec(`
    insert or ignore into cycle_settings (id) values (1);
    insert into category_groups (id, name) values ('bills', 'Bills');
    insert into categories (id, group_id, name) values ('prime', 'bills', 'Amazon Prime');
    insert into category_rules (category_id, funding_goal_type, funding_goal_amount, funding_target_date) values ('prime', 'target_by_date', 5900, '2027-03-01');
    insert into category_rule_history (category_id, ending_before, rollover_mode, funding_goal_type, is_fixed_bill) values ('prime', '2026-11-25', 'carry_over', 'none', 0);
    insert into accounts (id, name, type) values ('wallet', 'Wallet', 'cash');
    insert into recurring_cash_entries (id, account_id, title, start_date, amount, interval) values ('rent', 'wallet', 'Rent', '2026-01-27', -85000, 'monthly');
    insert into recurring_cash_resolutions (schedule_id, due_date) values ('rent', '2026-01-27');
  `);

  it("migration 0014 keeps rules, schedules and their resolutions when the app opens an older budget", () => {
    const folder = mkdtempSync(path.join(tmpdir(), "saku-migrate-"));
    const file = path.join(folder, "budget.db");
    try {
      const sqlite = new Database(file);
      sqlite.pragma("foreign_keys = ON");
      const migrations = readMigrationFiles({ migrationsFolder: "drizzle" });
      for (const { sql } of migrations.slice(0, 14)) for (const statement of sql) sqlite.exec(statement);
      // Record the applied migrations the way drizzle does, so opening the app only runs 0014.
      sqlite.exec("create table __drizzle_migrations (id integer primary key autoincrement, hash text not null, created_at numeric)");
      for (const { hash, folderMillis } of migrations.slice(0, 14)) {
        sqlite.prepare("insert into __drizzle_migrations (hash, created_at) values (?, ?)").run(hash, folderMillis);
      }
      seedRulesAndSchedules(sqlite);
      sqlite.close();

      const database = openBudgetDatabase(file);
      try {
        expect(database.db.select().from(schema.categoryRules).get()).toMatchObject({ categoryId: "prime",
          fundingTargetDate: "2027-03-01", fundingRepeatMonths: null });
        expect(database.db.select().from(schema.recurringCashEntries).get()).toMatchObject({ id: "rent", interval: "monthly" });
        expect(database.db.select().from(schema.recurringCashResolutions).all()).toHaveLength(1);
        expect(database.sqlite.pragma("foreign_key_check")).toEqual([]);
        expect(database.sqlite.pragma("foreign_keys", { simple: true })).toBe(1);
        database.sqlite.exec("update category_rules set funding_repeat_months = 12; update recurring_cash_entries set interval = 'yearly'");
        expect(() => database.sqlite.exec("update category_rules set funding_repeat_months = 25")).toThrow();
        expect(() => database.sqlite.exec("update category_rules set funding_goal_type = 'cap_max', funding_target_date = null")).toThrow();
      } finally { database.sqlite.close(); }
    } finally { rmSync(folder, { recursive: true, force: true }); }
  }, 30_000); // A real file plus every migration: slow on Windows CI runners.

  it("migration 0015 accepts every two months and keeps schedules and their resolutions", () => {
    const sqlite = new Database(":memory:");
    try {
      const migrations = readMigrationFiles({ migrationsFolder: "drizzle" });
      sqlite.pragma("foreign_keys = OFF"); // as openBudgetDatabase does while migrating
      for (const { sql } of migrations.slice(0, 14)) for (const statement of sql) sqlite.exec(statement);
      seedRulesAndSchedules(sqlite);
      for (const statement of migrations[14].sql) sqlite.exec(statement);
      sqlite.exec("update recurring_cash_entries set interval = 'yearly', window_days = 5, business_day_rule = 'next_business_day', end_date = '2028-01-01', active = 0");
      expect(() => sqlite.exec("update recurring_cash_entries set interval = 'bimonthly'")).toThrow();
      sqlite.pragma("foreign_keys = OFF");
      const before = sqlite.prepare("select * from recurring_cash_entries").all();
      for (const statement of migrations[15].sql) sqlite.exec(statement);
      expect(sqlite.prepare("select * from recurring_cash_entries").all()).toEqual(before);
      expect(sqlite.prepare("select * from recurring_cash_resolutions").all()).toHaveLength(1);
      expect(sqlite.pragma("foreign_key_check")).toEqual([]);
      sqlite.exec("update recurring_cash_entries set interval = 'bimonthly'");
      expect(() => sqlite.exec("update recurring_cash_entries set interval = 'sometimes'")).toThrow();
    } finally { sqlite.close(); }
  });

  it("restores a backup made before repeating goals and yearly schedules, and round-trips the new fields", () => {
    const database = openBudgetDatabase(":memory:");
    try {
      const sqlite = new Database(":memory:");
      let source: string;
      try {
        sqlite.pragma("foreign_keys = ON");
        for (const { sql } of readMigrationFiles({ migrationsFolder: "drizzle" }).slice(0, 14)) for (const statement of sql) sqlite.exec(statement);
        seedRulesAndSchedules(sqlite);
        source = exportBudgetBackup({ sqlite, db: drizzle(sqlite, { schema }) });
      } finally { sqlite.close(); }
      expect(JSON.parse(source).tables.category_rules[0]).not.toHaveProperty("funding_repeat_months");
      restoreBudgetBackup(database, source);
      expect(database.db.select().from(schema.categoryRules).get()).toMatchObject({ fundingRepeatMonths: null });
      expect(database.db.select().from(schema.categoryRuleHistory).get()).toMatchObject({ fundingRepeatMonths: null });

      database.sqlite.exec("update category_rules set funding_repeat_months = 12; update recurring_cash_entries set interval = 'yearly'");
      const current = exportBudgetBackup(database);
      database.sqlite.exec("update category_rules set funding_repeat_months = null; update recurring_cash_entries set interval = 'monthly'");
      restoreBudgetBackup(database, current);
      expect(database.db.select().from(schema.categoryRules).get()).toMatchObject({ fundingRepeatMonths: 12 });
      expect(database.db.select().from(schema.recurringCashEntries).get()).toMatchObject({ interval: "yearly" });
      expect(database.db.select().from(schema.recurringCashResolutions).all()).toHaveLength(1);
    } finally { database.sqlite.close(); }
  });

  describe("after a later release adds a table and columns", () => {
    const upgraded = () => {
      const database = openBudgetDatabase(":memory:");
      database.sqlite.exec(`
        create table tags (id text primary key not null, name text not null);
        alter table accounts add color text not null default 'blue';
        alter table accounts add nickname text;
        insert into __drizzle_migrations (hash, created_at) values ('later', 9999999999999);
      `);
      return database;
    };
    const currentBackup = () => {
      const database = openBudgetDatabase(":memory:");
      try {
        database.db.insert(schema.accounts).values({ id: "wallet", name: "Wallet", type: "cash" }).run();
        return JSON.parse(exportBudgetBackup(database));
      } finally { database.sqlite.close(); }
    };

    it.each(["recorded", "unrecorded"])("restores a backup with a %s schema number", (kind) => {
      const database = upgraded();
      try {
        database.sqlite.exec("insert into tags values ('old', 'Old')");
        const backup = currentBackup();
        expect(backup.schema).toBe(readMigrationFiles({ migrationsFolder: "drizzle" }).length);
        if (kind === "unrecorded") delete backup.schema;
        const source = JSON.stringify(backup);
        expect(previewBudgetBackup(database, source)).toMatchObject({ accounts: 1, tags: 0 });
        restoreBudgetBackup(database, source);
        expect(database.sqlite.prepare("select id, color, nickname from accounts").all()).toEqual([{ id: "wallet", color: "blue", nickname: null }]);
        expect(database.sqlite.prepare("select * from tags").all()).toEqual([]);
      } finally { database.sqlite.close(); }
    });

    it("still rejects damaged backups", () => {
      const database = upgraded();
      try {
        const withoutOriginal = currentBackup();
        delete withoutOriginal.tables.transactions;
        const withUnknown = currentBackup();
        withUnknown.tables.mystery = [];
        const withoutName = currentBackup();
        delete withoutName.tables.accounts[0].name;
        const sameRelease = JSON.parse(exportBudgetBackup(database));
        delete sameRelease.tables.tags;
        for (const backup of [withoutOriginal, withUnknown, withoutName, sameRelease, { ...currentBackup(), schema: "15" }]) {
          expect(() => previewBudgetBackup(database, JSON.stringify(backup))).toThrow(/invalid/);
        }
      } finally { database.sqlite.close(); }
    });

    it("asks for an update when the backup is newer than Saku", () => {
      const newer = upgraded();
      const database = openBudgetDatabase(":memory:");
      try {
        expect(() => previewBudgetBackup(database, exportBudgetBackup(newer))).toThrow(/newer version/);
      } finally { newer.sqlite.close(); database.sqlite.close(); }
    });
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
