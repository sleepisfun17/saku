import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import type { BudgetDatabase } from ".";

const automatic = /^auto-\d{8}\.db$/;

/** Write today's snapshot once and keep the newest `keep`. Returns the new file, or null if today's already exists. */
export function autoBackup({ sqlite }: BudgetDatabase, directory: string, keep = 14, now = new Date()) {
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("");
  const target = path.join(/*turbopackIgnore: true*/ directory, `auto-${day}.db`);
  if (existsSync(/*turbopackIgnore: true*/ target)) return null;

  mkdirSync(/*turbopackIgnore: true*/ directory, { recursive: true });
  const partial = `${target}.partial`;
  try {
    // VACUUM INTO refuses to overwrite, so clear anything an interrupted run left behind.
    rmSync(/*turbopackIgnore: true*/ partial, { force: true });
    sqlite.prepare("VACUUM INTO ?").run(partial);
    renameSync(/*turbopackIgnore: true*/ partial, target);
  } finally {
    rmSync(/*turbopackIgnore: true*/ partial, { force: true });
  }

  const limit = Number.isInteger(keep) && keep > 0 ? keep : 14;
  for (const name of readdirSync(/*turbopackIgnore: true*/ directory).filter((file) => automatic.test(file)).sort().slice(0, -limit)) {
    rmSync(/*turbopackIgnore: true*/ path.join(directory, name), { force: true });
  }
  return target;
}
