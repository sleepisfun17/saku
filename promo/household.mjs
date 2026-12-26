// Creates the sample databases and runs Saku on copies of them. Needs `npm run deploy:build` first.
import { execFile, spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, openSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { sleep } from "./browser.mjs";

export const promo = fileURLToPath(new URL("./", import.meta.url));
const root = join(promo, "..");
const clock = join(promo, "clock.cjs");
export const moments = {
  december: "2026-12-09T10:00:00+09:00",
  shots: "2026-12-09T10:00:00+09:00",
  payday: "2026-11-25T09:00:00+09:00",
  "id-december": "2026-12-09T10:00:00+07:00",
  "id-shots": "2026-12-09T10:00:00+07:00",
  "id-payday": "2026-11-25T09:00:00+07:00",
  "id-mudik": "2026-11-25T09:00:00+07:00",
};

/** The household decides the language too. */
export const languageOf = (household) => (household.startsWith("id-") ? "id" : "en");

export function newRun() {
  mkdirSync(join(promo, ".work"), { recursive: true });
  return mkdtempSync(join(promo, ".work/run-"));
}

export const seedHouseholds = (run, names) => Promise.all(names.map((name) => promisify(execFile)(process.execPath,
  ["--require", clock, "--import", "tsx", join(promo, "seed.ts"), join(run, `${name}.db`), name],
  { cwd: root, env: { ...process.env, SAKU_PROMO_NOW: moments[name] } })));

/** Starts Saku on its own copy of a household, so nothing done in one scene shows in another. */
export async function serve(run, household, name, port) {
  const base = `http://127.0.0.1:${port}`;
  if (await fetch(base).then(() => true, () => false)) throw new Error(`Port ${port} is already in use.`);
  const file = join(run, `${name}.scene.db`);
  copyFileSync(join(run, `${household}.db`), file);
  const log = openSync(join(run, `${name}.log`), "w");
  const server = spawn(process.execPath, ["--require", clock, join(root, "scripts/start-production.mjs")], {
    cwd: root, stdio: ["ignore", log, log],
    env: { ...process.env, SAKU_PROMO_NOW: moments[household], SAKU_DB_PATH: file, SAKU_BACKUP_DIR: join(run, `${name}-backups`), SAKU_PORT: String(port) },
  });
  process.once("exit", () => server.kill());
  for (let tries = 0; tries < 100; tries += 1) {
    if (await fetch(`${base}/manifest.json`).then(({ ok }) => ok, () => false)) return { base, stop: () => server.kill() };
    await sleep(150);
  }
  server.kill();
  throw new Error(`Saku did not start for ${name}.`);
}
