import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const standalone = new URL(".next/standalone/", root);
const server = new URL("server.js", standalone);
const assets = [".next/static/", "public/manifest.json", "drizzle/meta/_journal.json"];

if (!existsSync(server) || assets.some((file) => !existsSync(new URL(file, standalone)))) {
  throw new Error("Run npm run deploy:build before starting Saku.");
}

const env = new URL(".env.saku", root);
if (existsSync(env)) loadEnvFile(fileURLToPath(env));

const port = process.env.SAKU_PORT ?? "3211";
if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
  throw new Error("Set SAKU_PORT to a valid TCP port from 1 to 65535.");
}

process.env.NODE_ENV = "production";
process.env.HOSTNAME = "127.0.0.1";
process.env.PORT = port;
process.env.SAKU_DB_PATH = resolve(fileURLToPath(root), process.env.SAKU_DB_PATH || "data/budget.db");

await import(server.href);
