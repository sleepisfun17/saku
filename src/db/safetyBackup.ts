import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { BudgetDatabase } from ".";

const keptCopies = 5;

/** Where every automatic copy goes, or null for an in-memory database. */
export function backupDirectory({ sqlite }: BudgetDatabase) {
  if (sqlite.memory) return null;
  return process.env.SAKU_BACKUP_DIR || path.join(path.dirname(sqlite.name), "backups");
}

/** Save the budget before replacing it, and keep the newest copies of each kind. A failed write throws, so the caller stops. */
export function saveSafetyBackup(database: BudgetDatabase, kind: "pre-reset" | "pre-restore", source: string, now = new Date()) {
  const directory = backupDirectory(database);
  if (!directory) return null;
  mkdirSync(/*turbopackIgnore: true*/ directory, { recursive: true });
  const target = path.join(/*turbopackIgnore: true*/ directory, `${kind}-${now.toISOString().replace(/[:.]/g, "-")}.json`);
  const partial = `${target}.partial`;
  try {
    writeFileSync(/*turbopackIgnore: true*/ partial, source, "utf8");
    renameSync(/*turbopackIgnore: true*/ partial, target);
  } finally {
    rmSync(/*turbopackIgnore: true*/ partial, { force: true });
  }
  const copies = readdirSync(/*turbopackIgnore: true*/ directory)
    .filter((name) => name.startsWith(`${kind}-`) && /^pre-[a-z]+-\d{4}-\d\d-\d\dT[\d-]+Z\.json$/.test(name)).sort();
  for (const name of copies.slice(0, -keptCopies)) rmSync(/*turbopackIgnore: true*/ path.join(directory, name), { force: true });
  return target;
}
