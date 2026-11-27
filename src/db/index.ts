import { mkdirSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { cycleForMonth, shiftDate, shiftMonth, type PayCycle } from "../domain/cycleEngine";
import * as schema from "./schema";

export function openBudgetDatabase(filename = process.env.SAKU_DB_PATH ?? path.join(process.cwd(), "data", "budget.db")) {
  if (filename !== ":memory:") mkdirSync(path.dirname(filename), { recursive: true });
  const sqlite = new Database(filename);
  try {
    sqlite.pragma("foreign_keys = ON");
    sqlite.pragma("busy_timeout = 5000");
    sqlite.pragma("journal_mode = WAL");
    const db = drizzle(sqlite, { schema });
    migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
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

export function ensureCycleMonths(database: BudgetDatabase, firstMonth: string, lastMonth: string) {
  const { db, sqlite } = database;
  return sqlite.transaction(() => {
    const settings = readSettings(database);
    const existing = db.select().from(schema.payCycles).orderBy(schema.payCycles.nominalMonth).all();
    const byMonth = new Map(existing.map((cycle) => [cycle.nominalMonth, cycle]));
    const first = existing[0]?.nominalMonth;
    const last = existing.at(-1)?.nominalMonth;
    const start = first && first < firstMonth ? first : firstMonth;
    const end = last && last > lastMonth ? last : lastMonth;
    const insert = (cycle: PayCycle) => {
      const created = db.insert(schema.payCycles).values(cycle).returning().get();
      byMonth.set(created.nominalMonth, created);
    };

    for (let month = first ? shiftMonth(first, -1) : ""; month && month >= start; month = shiftMonth(month, -1)) {
      const next = byMonth.get(shiftMonth(month, 1))!;
      insert({ ...cycleForMonth(month, settings), endDate: shiftDate(next.startDate, -1) });
    }
    for (let month = last ? shiftMonth(last, 1) : start; month <= end; month = shiftMonth(month, 1)) {
      const previous = byMonth.get(shiftMonth(month, -1));
      const cycle = cycleForMonth(month, settings);
      insert({ ...cycle, startDate: previous ? shiftDate(previous.endDate, 1) : cycle.startDate });
    }
    return byMonth;
  }).immediate();
}
