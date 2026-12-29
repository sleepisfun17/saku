import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(desktopDir, "..");
const standaloneSrc = path.join(repoRoot, ".next", "standalone");
const appServerDir = path.join(desktopDir, "app-server");
const appIcon = path.join(desktopDir, "build", "icon.ico");

if (!existsSync(path.join(standaloneSrc, "server.js"))) {
  throw new Error('Missing ".next/standalone/server.js". Run "npm run deploy:build" from the repository root first.');
}
if (!existsSync(appIcon)) {
  throw new Error(`Missing app icon at "${appIcon}". Run "npm run icons" from the repository root.`);
}

console.log("Staging Next.js standalone server into desktop/app-server...");
rmSync(appServerDir, { recursive: true, force: true });
// Never package a database: the desktop app keeps its own in the user's AppData folder.
const isDatabaseFile = (source) => /\.db(-wal|-shm|-journal)?$/i.test(source);
cpSync(standaloneSrc, appServerDir, {
  recursive: true,
  filter: (source) => path.relative(standaloneSrc, source).split(path.sep)[0] !== "data" && !isDatabaseFile(source),
});

// Next traces sharp (a dev-only icon tool here) for image optimisation, which Saku never uses.
// Dropping it and its native libvips binaries keeps ~20 MB out of the app.
for (const name of ["sharp", "@img"]) rmSync(path.join(appServerDir, "node_modules", name), { recursive: true, force: true });

const require = createRequire(import.meta.url);
const electronPkg = require("electron/package.json");
const electronPath = require("electron");
const electronVersion = electronPkg.version;

console.log("Checking better-sqlite3 under Electron Node ABI...");
const probeScript = [
  'const path = require("node:path");',
  'const Database = require("better-sqlite3");',
  'new Database(":memory:").close();',
  'const root = path.dirname(require.resolve("better-sqlite3/package.json"));',
  'const addon = Object.keys(require.cache).find((f) => f.startsWith(root) && f.endsWith(".node"));',
  'if (!addon) process.exit(2);',
  'process.stdout.write(path.relative(root, addon));',
].join(" ");

let probe = spawnSync(electronPath, ["-e", probeScript], {
  cwd: desktopDir,
  env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
  encoding: "utf8",
});

if (probe.status !== 0) {
  console.log(`Rebuilding better-sqlite3 for Electron ${electronVersion}...`);
  const rebuildCli = require.resolve("@electron/rebuild/lib/cli.js");
  execFileSync(process.execPath, [rebuildCli, "-f", "-w", "better-sqlite3", "-v", electronVersion], {
    cwd: desktopDir,
    stdio: "inherit",
  });
  probe = spawnSync(electronPath, ["-e", probeScript], {
    cwd: desktopDir,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    encoding: "utf8",
  });
  if (probe.status !== 0) {
    throw new Error(`Electron better-sqlite3 probe failed:\n${probe.stderr || probe.stdout}`);
  }
}

const addonRelPath = probe.stdout.trim();
const sourceAddon = path.join(desktopDir, "node_modules", "better-sqlite3", addonRelPath);
if (!existsSync(sourceAddon)) {
  throw new Error(`SQLite addon not found at "${sourceAddon}".`);
}

// The package carries a build for every system; ship only the one Electron just loaded.
const targetSqlite = path.join(appServerDir, "node_modules", "better-sqlite3");
for (const name of ["prebuilds", "build"]) rmSync(path.join(targetSqlite, name), { recursive: true, force: true });
const targetAddon = path.join(targetSqlite, addonRelPath);
mkdirSync(path.dirname(targetAddon), { recursive: true });
cpSync(sourceAddon, targetAddon);
// Next leaves the licence out of its trace, and it has to ship with the code.
cpSync(path.join(desktopDir, "node_modules", "better-sqlite3", "LICENSE"), path.join(targetSqlite, "LICENSE"));

console.log("Verifying better-sqlite3 and the server flags under Electron...");
const smoke = spawnSync(
  electronPath,
  [...require("../server-flags.cjs"), "-e", 'const Database = require("./app-server/node_modules/better-sqlite3"); new Database(":memory:").close();'],
  {
    cwd: desktopDir,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    encoding: "utf8",
  },
);
if (smoke.status !== 0) {
  throw new Error(`Electron server smoke check failed:\n${smoke.stderr || smoke.stdout}`);
}

console.log("Desktop server staging complete.");
