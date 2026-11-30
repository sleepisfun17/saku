import { cpSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const standalone = new URL(".next/standalone/", root);

if (!existsSync(new URL("server.js", standalone))) {
  throw new Error("Build Saku before staging the production server.");
}

for (const [source, destination] of [[".next/static", ".next/static"], ["public", "public"], ["drizzle", "drizzle"]]) {
  cpSync(fileURLToPath(new URL(source, root)), fileURLToPath(new URL(destination, standalone)), { recursive: true });
}
mkdirSync(new URL("scripts/", standalone), { recursive: true });
for (const name of ["start-production.mjs", "install-windows-task.ps1", "install-windows-task.bat"]) {
  const file = `scripts/${name}`;
  cpSync(fileURLToPath(new URL(file, root)), fileURLToPath(new URL(file, standalone)));
}

console.log("Saku production server is ready. Start it with npm run deploy:start.");
