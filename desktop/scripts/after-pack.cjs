// electron-builder afterPack hook. electron-builder never copies node_modules folders found inside
// extraResources, so copy the staged server's dependencies here, then fail the build if the packaged
// server is incomplete or carries user data.
const fs = require("node:fs");
const path = require("node:path");

function findDatabases(directory, found = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) findDatabases(full, found);
    else if (/\.db(-wal|-shm|-journal)?$/i.test(entry.name)) found.push(full);
  }
  return found;
}

exports.default = async function verifyPackage(context) {
  const server = path.join(context.appOutDir, "resources", "app-server");
  const stagedModules = path.join(__dirname, "..", "app-server", "node_modules");
  if (!fs.existsSync(stagedModules)) throw new Error('Run "node scripts/prepare.mjs" before packaging.');
  fs.cpSync(stagedModules, path.join(server, "node_modules"), { recursive: true, dereference: true });

  const required = [
    "server.js",
    ".next/BUILD_ID",
    "node_modules/next/package.json",
    "drizzle/meta/_journal.json",
    "public/manifest.json",
  ];
  const missing = required.filter((file) => !fs.existsSync(path.join(server, file)));
  const sqliteDir = path.join(server, "node_modules", "better-sqlite3");
  const hasAddon =
    fs.existsSync(path.join(sqliteDir, "build", "Release", "better_sqlite3.node")) ||
    (fs.existsSync(path.join(sqliteDir, "prebuilds")) &&
      fs.readdirSync(path.join(sqliteDir, "prebuilds")).some((f) => f.endsWith(".node")));
  if (!hasAddon) missing.push("node_modules/better-sqlite3 native addon");
  if (missing.length) throw new Error(`Packaged Saku server is missing: ${missing.join(", ")}`);

  const databases = findDatabases(server);
  if (databases.length) throw new Error(`Packaged Saku server must not contain databases: ${databases.join(", ")}`);
};
