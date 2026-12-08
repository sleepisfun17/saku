import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const standalone = new URL(".next/standalone/", root);

if (!existsSync(new URL("server.js", standalone))) {
  throw new Error("Build Saku before staging the production server.");
}

// The standalone trace may omit the platform-specific SQLite addon.
const require = createRequire(import.meta.url);
const addonName = "better_sqlite3.node";
let addon;
try {
  const Database = require("better-sqlite3");
  new Database(":memory:").close();
  addon = Object.keys(require.cache).find((filename) => basename(filename) === addonName);
  if (!addon) throw new Error("SQLite addon was not loaded.");
} catch (error) {
  throw new Error("SQLite’s native binding is unavailable. Run npm ci with Saku’s project install-script approval and the same Node.js used for deployment.", { cause: error });
}

const sqlitePackage = new URL("node_modules/better-sqlite3/", standalone);
const addonDirectory = new URL("build/Release/", sqlitePackage);
mkdirSync(addonDirectory, { recursive: true });
cpSync(addon, fileURLToPath(new URL(addonName, addonDirectory)));
const StagedDatabase = require(fileURLToPath(sqlitePackage));
new StagedDatabase(":memory:").close();

// Next traces the default database path (./data/budget.db) and copies it into the build.
// Next's outputFileTracingExcludes doesn't match on Windows, so drop it here: never ship user data.
rmSync(new URL("data/", standalone), { recursive: true, force: true });

for (const [source, destination] of [[".next/static", ".next/static"], ["public", "public"], ["drizzle", "drizzle"]]) {
  cpSync(fileURLToPath(new URL(source, root)), fileURLToPath(new URL(destination, standalone)), { recursive: true });
}
mkdirSync(new URL("scripts/", standalone), { recursive: true });
for (const name of ["start-production.mjs", "install-windows-task.ps1", "install-windows-task.bat"]) {
  const file = `scripts/${name}`;
  cpSync(fileURLToPath(new URL(file, root)), fileURLToPath(new URL(file, standalone)));
}

console.log("Saku production server is ready. Start it with npm run deploy:start.");
