import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const published = existsSync(new URL(".saku-published", root));
const standalone = published ? root : new URL(".next/standalone/", root);
const storage = published ? new URL("../", root) : root;
const server = new URL("server.js", standalone);
const assets = [".next/static/", "public/manifest.json", "drizzle/meta/_journal.json"];

if (!existsSync(server) || assets.some((file) => !existsSync(new URL(file, standalone)))) {
  throw new Error("Run npm run deploy:build before starting Saku.");
}

const env = new URL(".env.saku", storage);
if (existsSync(env)) loadEnvFile(fileURLToPath(env));

const port = process.env.SAKU_PORT ?? "3211";
if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
  throw new Error("Set SAKU_PORT to a valid TCP port from 1 to 65535.");
}

process.env.NODE_ENV = "production";
process.env.HOSTNAME = "127.0.0.1";
process.env.PORT = port;
process.env.SAKU_DB_PATH = resolve(fileURLToPath(storage), process.env.SAKU_DB_PATH || "data/budget.db");
process.env.SAKU_BACKUP_DIR = resolve(fileURLToPath(storage), process.env.SAKU_BACKUP_DIR || "backups");

await import(server.href);
