import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openBudgetDatabase, type BudgetDatabase } from ".";
import { exportBudgetBackup, restoreBudgetBackup } from "./backup";
import { resetBudget } from "./resetBudget";
import { saveSafetyBackup } from "./safetyBackup";
import { accounts } from "./schema";

describe("copies made before replacing a budget", () => {
  let folder: string;
  let database: BudgetDatabase;
  const accountIds = () => database.db.select({ id: accounts.id }).from(accounts).all().map(({ id }) => id);

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), "saku-safety-"));
    vi.stubEnv("SAKU_BACKUP_DIR", path.join(folder, "elsewhere"));
    database = openBudgetDatabase(path.join(folder, "budget.db"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    database.sqlite.close();
    rmSync(folder, { recursive: true, force: true });
  });

  it("saves the current budget before a restore, and that copy restores", () => {
    const empty = exportBudgetBackup(database);
    database.db.insert(accounts).values({ id: "mine", name: "Mine", type: "cash" }).run();
    const { backupPath } = restoreBudgetBackup(database, empty);
    expect(accountIds()).toEqual([]);
    expect(path.dirname(backupPath!)).toBe(path.join(folder, "elsewhere"));
    restoreBudgetBackup(database, readFileSync(backupPath!, "utf8"));
    expect(accountIds()).toEqual(["mine"]);
  });

  it("writes reset copies to SAKU_BACKUP_DIR, or beside the budget without it", () => {
    expect(path.dirname(resetBudget(database, "empty").backupPath!)).toBe(path.join(folder, "elsewhere"));
    vi.stubEnv("SAKU_BACKUP_DIR", "");
    expect(path.dirname(resetBudget(database, "empty").backupPath!)).toBe(path.join(folder, "backups"));
  });

  it("changes nothing when the copy cannot be written", () => {
    const empty = exportBudgetBackup(database);
    database.db.insert(accounts).values({ id: "mine", name: "Mine", type: "cash" }).run();
    writeFileSync(path.join(folder, "blocked"), "a file, not a folder");
    vi.stubEnv("SAKU_BACKUP_DIR", path.join(folder, "blocked"));
    expect(() => restoreBudgetBackup(database, empty)).toThrow();
    expect(() => resetBudget(database, "empty")).toThrow();
    expect(accountIds()).toEqual(["mine"]);
  });

  it("does not save a copy for an invalid backup", () => {
    expect(() => restoreBudgetBackup(database, "{}")).toThrow(/invalid/);
    expect(readdirSync(folder)).not.toContain("elsewhere");
  });

  it("keeps the newest five of each kind and leaves other files alone", () => {
    const directory = path.join(folder, "elsewhere");
    saveSafetyBackup(database, "pre-restore", "{}", new Date(Date.UTC(2020, 0, 1)));
    writeFileSync(path.join(directory, "pre-reset-notes.json"), "mine");
    writeFileSync(path.join(directory, "pre-reset-2019-01-01T00-00-00Z.json"), "from an earlier release");
    for (let day = 1; day <= 6; day++) saveSafetyBackup(database, "pre-reset", "{}", new Date(Date.UTC(2026, 0, day)));
    expect(readdirSync(directory).sort()).toEqual([
      ...[2, 3, 4, 5, 6].map((day) => `pre-reset-2026-01-0${day}T00-00-00-000Z.json`), "pre-reset-notes.json",
      "pre-restore-2020-01-01T00-00-00-000Z.json"]);
  });
});
