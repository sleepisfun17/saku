import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(desktopDir, "..");
const standaloneSrc = path.join(repoRoot, ".next", "standalone");
const appServerDir = path.join(desktopDir, "app-server");
const iconSrc = path.join(repoRoot, "public", "icons", "saku-512.png");
const iconDest = path.join(desktopDir, "icon.png");

if (!existsSync(path.join(standaloneSrc, "server.js"))) {
  throw new Error('Missing ".next/standalone/server.js". Run "npm run deploy:build" from the repository root first.');
}
if (!existsSync(iconSrc)) {
  throw new Error(`Missing app icon at "${iconSrc}".`);
}

console.log("Staging Next.js standalone server into desktop/app-server...");
rmSync(appServerDir, { recursive: true, force: true });
// Never package a database: the desktop app keeps its own in the user's AppData folder.
const isDatabaseFile = (source) => /\.db(-wal|-shm|-journal)?$/i.test(source);
cpSync(standaloneSrc, appServerDir, {
  recursive: true,
  filter: (source) => path.relative(standaloneSrc, source).split(path.sep)[0] !== "data" && !isDatabaseFile(source),
});
cpSync(iconSrc, iconDest);

const require = createRequire(import.meta.url);
const electronPkg = require("electron/package.json");
const electronPath = require("electron");
const electronVersion = electronPkg.version;

console.log(`Rebuilding better-sqlite3 for Electron ${electronVersion}...`);
const rebuildCli = require.resolve("@electron/rebuild/lib/cli.js");
execFileSync(process.execPath, [rebuildCli, "-f", "-w", "better-sqlite3", "-v", electronVersion], {
  cwd: desktopDir,
  stdio: "inherit",
});

const rebuiltAddon = path.join(desktopDir, "node_modules", "better-sqlite3", "build", "Release", "better_sqlite3.node");
if (!existsSync(rebuiltAddon)) {
  throw new Error(`Rebuilt SQLite addon not found at "${rebuiltAddon}".`);
}

const targetAddonDir = path.join(appServerDir, "node_modules", "better-sqlite3", "build", "Release");
mkdirSync(targetAddonDir, { recursive: true });
cpSync(rebuiltAddon, path.join(targetAddonDir, "better_sqlite3.node"));

console.log("Verifying better-sqlite3 under Electron Node ABI...");
const smoke = spawnSync(
  electronPath,
  ["-e", 'const Database = require("./app-server/node_modules/better-sqlite3"); new Database(":memory:").close();'],
  {
    cwd: desktopDir,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    encoding: "utf8",
  },
);
if (smoke.status !== 0) {
  throw new Error(`Electron better-sqlite3 smoke check failed:\n${smoke.stderr || smoke.stdout}`);
}

console.log("Desktop server staging complete.");
