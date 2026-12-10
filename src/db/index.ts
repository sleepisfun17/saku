import { mkdirSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { assertDate, cycleForDate, cycleForMonth, shiftDate, shiftMonth, type PayCycle } from "../domain/cycleEngine";
import * as schema from "./schema";

export function openBudgetDatabase(filename = process.env.SAKU_DB_PATH ?? path.join(process.cwd(), "data", "budget.db")) {
  if (filename !== ":memory:") mkdirSync(path.dirname(filename), { recursive: true });
  const sqlite = new Database(filename);
  try {
    sqlite.pragma("busy_timeout = 5000");
    sqlite.pragma("journal_mode = WAL");
    const db = drizzle(sqlite, { schema });
    // Migrations that rebuild a referenced table must run with foreign keys off: the migrator wraps them in a
    // transaction, where their own `PRAGMA foreign_keys=OFF` is ignored. Verify the links before turning them back on.
    sqlite.pragma("foreign_keys = OFF");
    migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
    if ((sqlite.pragma("foreign_key_check") as unknown[]).length) throw new Error("A database migration left broken links between tables.");
    sqlite.pragma("foreign_keys = ON");
    db.insert(schema.cycleSettings).values({ id: 1 }).onConflictDoNothing().run();
    return { sqlite, db };
  } catch (error) {
    sqlite.close();
    throw error;
  }
}

export type BudgetDatabase = ReturnType<typeof openBudgetDatabase>;
let connection: BudgetDatabase | undefined;
export function budgetDatabase(): BudgetDatabase {
  return connection ??= openBudgetDatabase();
}

export function readSettings({ db }: BudgetDatabase) {
  const settings = db.select().from(schema.cycleSettings).where(eq(schema.cycleSettings.id, 1)).get();
  if (!settings) throw new Error("Budget settings are missing.");
  return settings;
}

type CycleDateRange = { firstDate: string; lastDate: string };
type CycleRange = { firstMonth: string; lastMonth: string } & Partial<CycleDateRange>
  | { firstMonth?: undefined; lastMonth?: undefined } & CycleDateRange;

export function ensureCycleMonths(database: BudgetDatabase, firstMonth: string, lastMonth: string, dates?: CycleDateRange) {
  return ensureCycles(database, { firstMonth, lastMonth, ...dates });
}

export function ensureCycleDates(database: BudgetDatabase, firstDate: string, lastDate = firstDate) {
  return ensureCycles(database, { firstDate, lastDate });
}

function ensureCycles(database: BudgetDatabase, { firstMonth, lastMonth, firstDate, lastDate }: CycleRange) {
  if (firstDate) assertDate(firstDate);
  if (lastDate) assertDate(lastDate);
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const settings = readSettings(database);
    const existing = db.select().from(schema.payCycles).orderBy(schema.payCycles.nominalMonth).all();
    const byMonth = new Map(existing.map((cycle) => [cycle.nominalMonth, cycle]));
    const insert = (cycle: PayCycle) => {
      const created = db.insert(schema.payCycles).values(cycle).returning().get();
      byMonth.set(created.nominalMonth, created);
      return created;
    };

    let first = existing[0] ?? insert(firstMonth === undefined ? cycleForDate(firstDate, settings) : cycleForMonth(firstMonth, settings));
    let last = existing.at(-1) ?? first;
    while ((firstMonth && first.nominalMonth > firstMonth) || (firstDate && first.startDate > firstDate)) {
      const cycle = cycleForMonth(shiftMonth(first.nominalMonth, -1), settings);
      const endDate = shiftDate(first.startDate, -1);
      // A shifted payday can land past the saved boundary. Keep the new cycle nonempty.
      first = insert({ ...cycle, startDate: cycle.startDate < endDate ? cycle.startDate : endDate, endDate });
    }
    while ((lastMonth && last.nominalMonth < lastMonth) || (lastDate && last.endDate < lastDate)) {
      const cycle = cycleForMonth(shiftMonth(last.nominalMonth, 1), settings);
      const startDate = shiftDate(last.endDate, 1);
      last = insert({ ...cycle, startDate, endDate: cycle.endDate > startDate ? cycle.endDate : startDate });
    }
    return byMonth;
  }).immediate();
}
