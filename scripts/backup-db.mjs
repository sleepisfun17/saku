// Snapshot the published budget before a release is swapped in: node backup-db.mjs <appDir>
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { loadEnvFile } from "node:process";

const appDir = resolve(process.argv[2] ?? ".");
const env = join(appDir, ".env.saku");
if (existsSync(env)) loadEnvFile(env);
const source = resolve(appDir, process.env.SAKU_DB_PATH || "data/budget.db");

if (!existsSync(source)) {
  console.log("No budget database yet; skipping the pre-deploy snapshot.");
} else {
  const Database = createRequire(import.meta.url)("better-sqlite3");
  const directory = resolve(appDir, process.env.SAKU_BACKUP_DIR || "backups");
  mkdirSync(directory, { recursive: true });
  const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const target = join(directory, `pre-deploy-${stamp}.db`);
  const database = new Database(source, { fileMustExist: true });
  try {
    database.prepare("VACUUM INTO ?").run(target);
  } finally {
    database.close();
  }
  for (const name of readdirSync(directory).filter((file) => /^pre-deploy-\d{14}\.db$/.test(file)).sort().slice(0, -5)) {
    rmSync(join(directory, name), { force: true });
  }
  console.log(`Saved pre-deploy snapshot ${target}`);
}
