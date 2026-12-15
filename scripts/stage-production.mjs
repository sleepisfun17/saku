import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const standalone = new URL(".next/standalone/", root);

if (!existsSync(new URL("server.js", standalone))) {
  throw new Error("Build Saku before staging the production server.");
}

// The standalone trace may omit the platform-specific SQLite addon.
const require = createRequire(import.meta.url);
const sqliteRoot = dirname(require.resolve("better-sqlite3/package.json"));
let addon;
try {
  const Database = require("better-sqlite3");
  new Database(":memory:").close();
  addon = Object.keys(require.cache).find((filename) => filename.startsWith(sqliteRoot) && filename.endsWith(".node"));
  if (!addon) throw new Error("SQLite addon was not loaded.");
} catch (error) {
  throw new Error("SQLite’s native binding is unavailable. Run npm ci with Saku’s project install-script approval and the same Node.js used for deployment.", { cause: error });
}

const sqlitePackage = new URL("node_modules/better-sqlite3/", standalone);
const targetAddon = new URL(relative(sqliteRoot, addon).replaceAll("\\", "/"), sqlitePackage);
mkdirSync(dirname(fileURLToPath(targetAddon)), { recursive: true });
cpSync(addon, fileURLToPath(targetAddon));
const StagedDatabase = require(fileURLToPath(sqlitePackage));
new StagedDatabase(":memory:").close();

// Next traces the default database path (./data/budget.db) and copies it into the build.
// Next's outputFileTracingExcludes doesn't match on Windows, so drop it here: never ship user data.
for (const name of ["data/", "backups/"]) rmSync(new URL(name, standalone), { recursive: true, force: true });

for (const [source, destination] of [[".next/static", ".next/static"], ["public", "public"], ["drizzle", "drizzle"]]) {
  cpSync(fileURLToPath(new URL(source, root)), fileURLToPath(new URL(destination, standalone)), { recursive: true });
}
mkdirSync(new URL("scripts/", standalone), { recursive: true });
for (const name of ["start-production.mjs", "backup-db.mjs", "install-windows-task.ps1", "install-windows-task.bat"]) {
  const file = `scripts/${name}`;
  cpSync(fileURLToPath(new URL(file, root)), fileURLToPath(new URL(file, standalone)));
}

console.log("Saku production server is ready. Start it with npm run deploy:start.");
