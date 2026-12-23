import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, rmdir } from "node:fs/promises";
import { get } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

function statusForHost(url, host) {
  return new Promise((resolve, reject) => {
    get(url, { headers: { host }, timeout: 2000 }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).on("error", reject);
  });
}

async function checkServer(url) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const page = await fetch(url, { signal: AbortSignal.timeout(2000) }).catch(() => null);
    if (page?.ok) {
      assert.match(await page.text(), /<title>[^<]*Saku/);
      assert.match(page.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
      assert.equal(page.headers.get("x-frame-options"), "DENY");
      assert.equal(page.headers.get("x-content-type-options"), "nosniff");
      assert.equal(page.headers.get("x-powered-by"), null);
      const manifest = await fetch(new URL("/manifest.json", url), { signal: AbortSignal.timeout(2000) });
      assert.equal(manifest.status, 200);
      assert.equal((await manifest.json()).display, "standalone");
      const backupUrl = new URL("/api/backup", url);
      const backup = await fetch(backupUrl, { signal: AbortSignal.timeout(2000) });
      assert.equal(backup.status, 200);
      const body = new FormData();
      // Padding past 10 MB catches Next cutting off large uploads.
      body.set("backup", new Blob([await backup.blob(), " ".repeat(11 * 1024 * 1024)]), "smoke-backup.json");
      body.set("operation", "preview");
      const preview = await fetch(backupUrl, { method: "POST", body, signal: AbortSignal.timeout(10000) });
      assert.equal(preview.status, 200);
      assert.equal((await preview.json()).counts.cycle_settings, 1);
      const crossSite = await fetch(backupUrl, { method: "POST", headers: { origin: "http://evil.example" }, signal: AbortSignal.timeout(2000) });
      assert.equal(crossSite.status, 403);
      for (const path of ["/", "/api/backup", "/manifest.json"]) {
        assert.equal(await statusForHost(new URL(path, url), "evil.example"), 403);
      }
      assert.equal(await statusForHost(backupUrl, "saku.tail1234.ts.net"), 200);
      console.log("Saku served the workspace and manifest, previewed a large backup, and refused unknown hosts and origins.");
      return;
    }
    await page?.body?.cancel();
    await delay(500);
  }
  throw new Error("Saku did not serve the workspace.");
}

if (process.argv[2]) {
  await checkServer(process.argv[2]);
} else {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  await new Promise((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
  const storage = await mkdtemp(join(tmpdir(), "saku-smoke-"));
  const server = spawn(process.execPath, [fileURLToPath(new URL("start-production.mjs", import.meta.url))], {
    env: { ...process.env, SAKU_PORT: String(port), SAKU_DB_PATH: join(storage, "smoke.db"), SAKU_BACKUP_DIR: join(storage, "backups") },
    stdio: "inherit",
    windowsHide: true,
  });
  const closed = new Promise((resolve) => server.once("close", resolve));
  const failed = new Promise((_, reject) => {
    server.once("error", reject);
    server.once("exit", (code) => reject(new Error(`Saku exited during the smoke check (code ${code}).`)));
  });
  try {
    await Promise.race([checkServer(`http://127.0.0.1:${port}`), failed]);
  } finally {
    server.kill();
    await closed;
    for (const file of ["smoke.db", "smoke.db-wal", "smoke.db-shm", "smoke.db-journal"]) {
      await rm(join(storage, file), { force: true });
    }
    await rm(join(storage, "backups"), { recursive: true, force: true });
    await rmdir(storage);
  }
}
