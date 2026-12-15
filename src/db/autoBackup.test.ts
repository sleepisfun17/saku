import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openBudgetDatabase, type BudgetDatabase } from ".";
import { autoBackup } from "./autoBackup";

describe("autoBackup", () => {
  let directory: string;
  let database: BudgetDatabase;

  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), "saku-backup-"));
    database = openBudgetDatabase(":memory:");
  });
  afterEach(() => {
    database.sqlite.close();
    rmSync(directory, { recursive: true, force: true });
  });

  it("writes one readable snapshot per day", () => {
    const now = new Date(2026, 0, 5);
    const file = autoBackup(database, directory, 14, now)!;
    expect(path.basename(file)).toBe("auto-20260105.db");
    expect(autoBackup(database, directory, 14, now)).toBeNull();
    const copy = new Database(file, { readonly: true });
    expect(copy.prepare("select count(*) from cycle_settings").pluck().get()).toBe(1);
    copy.close();
    expect(readdirSync(directory)).toEqual(["auto-20260105.db"]);
  });

  it("prunes only its own oldest files and replaces a stale partial", () => {
    writeFileSync(path.join(directory, "pre-deploy-20250101-000000.db"), "keep");
    writeFileSync(path.join(directory, "auto-20260103.db.partial"), "stale");
    for (const day of [1, 2, 3]) autoBackup(database, directory, 2, new Date(2026, 0, day));
    expect(readdirSync(directory).sort()).toEqual(["auto-20260102.db", "auto-20260103.db", "pre-deploy-20250101-000000.db"]);
  });
});
