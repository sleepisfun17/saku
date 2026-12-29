// electron-builder afterPack hook. electron-builder never copies node_modules folders found inside
// extraResources, so copy the staged server's dependencies here, then fail the build if the packaged
// server is incomplete, carries user data or has native files it doesn't need.
const fs = require("node:fs");
const path = require("node:path");

function findFiles(directory, pattern, found = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) findFiles(full, pattern, found);
    else if (pattern.test(entry.name)) found.push(full);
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
  // Look through all resources: a runtime dependency in desktop/package.json would add a second copy.
  const addons = findFiles(path.join(context.appOutDir, "resources"), /\.node$/i);
  if (!addons.some((file) => file.startsWith(sqliteDir + path.sep))) missing.push("node_modules/better-sqlite3 native addon");
  if (missing.length) throw new Error(`Packaged Saku server is missing: ${missing.join(", ")}`);

  if (addons.length > 1) throw new Error(`Packaged Saku needs only one native addon, but has: ${addons.join(", ")}`);

  const databases = findFiles(server, /\.db(-wal|-shm|-journal)?$/i);
  if (databases.length) throw new Error(`Packaged Saku server must not contain databases: ${databases.join(", ")}`);
};
