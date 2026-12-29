const { app, BrowserWindow, dialog, screen, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const serverFlags = require("./server-flags.cjs");
const { setupUpdates } = require("./updates.cjs");

let mainWindow = null;
let serverProcess = null;
let shuttingDown = false;
let serverReady = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

app.on("second-instance", () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

function listenPort(port) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on("error", reject);
    probe.listen(port, "127.0.0.1", () => {
      const address = probe.address();
      const chosen = typeof address === "object" && address ? address.port : port;
      probe.close(() => resolve(chosen));
    });
  });
}

async function findAvailablePort(preferred = 3211) {
  try {
    return await listenPort(preferred);
  } catch {
    return await listenPort(0);
  }
}

function waitForServer(url, child, stderrLines, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve();
    };

    child.once("exit", (code, signal) => {
      finish(new Error(`Local server exited unexpectedly (code=${code}, signal=${signal}).\n${stderrLines.join("")}`));
    });

    const check = () => {
      if (settled) return;
      if (Date.now() > deadline) {
        finish(new Error(`Timed out waiting for Saku server at ${url}.`));
        return;
      }
      const req = http.get(url, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) {
          finish();
        } else {
          setTimeout(check, 200);
        }
      });
      // Cancelling a slow request also raises "error", so only that handler tries again.
      req.on("error", () => setTimeout(check, 200));
      req.setTimeout(10000, () => req.destroy(new Error("Timed out")));
    };

    check();
  });
}

const defaultSize = { width: 1280, height: 840 };
const minimumSize = { width: 920, height: 620 };

function windowStatePath() {
  return path.join(app.getPath("userData"), "window-state.json");
}

// Restore the last size, position, and maximized state, unless the saved window would be
// unreachable (for example, it was on a monitor that is no longer connected).
function loadWindowState() {
  const { workArea } = screen.getPrimaryDisplay();
  const fallback = {
    width: Math.min(defaultSize.width, workArea.width),
    height: Math.min(defaultSize.height, workArea.height),
    maximized: false,
  };
  try {
    const saved = JSON.parse(fs.readFileSync(windowStatePath(), "utf8"));
    const { x, y, width, height } = saved;
    if (![x, y, width, height].every(Number.isFinite)) return fallback;
    if (width < minimumSize.width || height < minimumSize.height) return fallback;
    const reachable = screen.getAllDisplays().some(({ workArea: area }) =>
      Math.min(x + width, area.x + area.width) - Math.max(x, area.x) >= 100 &&
      Math.min(y + height, area.y + area.height) - Math.max(y, area.y) >= 50);
    if (!reachable) return fallback;
    return { x, y, width, height, maximized: saved.maximized === true };
  } catch {
    return fallback;
  }
}

function saveWindowState(window) {
  if (!window || window.isDestroyed() || window.isMinimized()) return;
  try {
    const state = { ...window.getNormalBounds(), maximized: window.isMaximized() };
    fs.writeFileSync(windowStatePath(), JSON.stringify(state));
  } catch {
    // Remembering the layout must never get in the way of using or closing the app.
  }
}

const keptBackups = 5;

// The first time a version runs (after an update or reinstall), copy the budget before the server
// opens it and applies migrations, so a bad update can be undone. The server isn't running yet, so
// copying the database file and its WAL is consistent.
function backupBeforeNewVersion(userDataDir, dbPath) {
  const version = app.getVersion();
  const marker = path.join(userDataDir, "last-version.txt");
  let previous = null;
  try {
    previous = fs.readFileSync(marker, "utf8").trim();
  } catch {
    // First run, or a version from before this marker existed.
  }
  if (previous === version) return;
  try {
    if (fs.existsSync(dbPath)) {
      const backupDir = path.join(userDataDir, "backups");
      fs.mkdirSync(backupDir, { recursive: true });
      const target = path.join(backupDir, `budget-before-${version}-${new Date().toISOString().slice(0, 10)}.db`);
      for (const suffix of ["", "-wal", "-shm"]) {
        if (fs.existsSync(dbPath + suffix)) fs.copyFileSync(dbPath + suffix, target + suffix);
      }
      const backups = fs.readdirSync(backupDir)
        .filter((name) => /^budget-before-.+\.db$/.test(name))
        .map((name) => ({ name, time: fs.statSync(path.join(backupDir, name)).mtimeMs }))
        .sort((a, b) => b.time - a.time);
      for (const { name } of backups.slice(keptBackups)) {
        for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(path.join(backupDir, name + suffix), { force: true });
      }
    }
    fs.writeFileSync(marker, version);
  } catch (error) {
    console.error("Could not back up the budget before this version:", error);
  }
}

function stopServer() {
  shuttingDown = true;
  if (serverProcess && !serverProcess.killed) {
    serverProcess.kill();
    serverProcess = null;
  }
}

// Opens before the server starts, so a slow computer shows something right away.
function createWindow() {
  const { maximized, ...bounds } = loadWindowState();
  const window = new BrowserWindow({
    ...bounds,
    minWidth: minimumSize.width,
    minHeight: minimumSize.height,
    backgroundColor: "#132238",
    title: "Saku",
    autoHideMenuBar: true,
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  if (maximized) window.maximize();
  // Opening the budget cancels this if it is still loading, which is fine.
  window.loadFile(path.join(__dirname, "splash.html")).catch(() => {});

  let saveTimer = null;
  const scheduleSave = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveWindowState(window), 500);
  };
  for (const event of ["resize", "move", "maximize", "unmaximize"]) window.on(event, scheduleSave);
  window.on("close", () => {
    clearTimeout(saveTimer);
    saveWindowState(window);
  });
  window.on("closed", () => {
    mainWindow = null;
  });
  return window;
}

async function startApp() {
  const serverDir = app.isPackaged
    ? path.join(process.resourcesPath, "app-server")
    : path.join(__dirname, "app-server");
  const serverEntry = path.join(serverDir, "server.js");

  if (!fs.existsSync(serverEntry)) {
    dialog.showErrorBox(
      "Saku failed to start",
      `Missing bundled server at:\n${serverEntry}\n\nRebuild the desktop app with "npm run desktop:build".`,
    );
    app.quit();
    return;
  }

  const userDataDir = app.getPath("userData");
  fs.mkdirSync(userDataDir, { recursive: true });
  const window = createWindow();
  mainWindow = window;
  const dbPath = path.join(userDataDir, "budget.db");
  backupBeforeNewVersion(userDataDir, dbPath);

  const port = await findAvailablePort(3211);
  if (shuttingDown) return;
  const url = `http://127.0.0.1:${port}`;
  const stderrLines = [];

  serverProcess = spawn(process.execPath, [...serverFlags, serverEntry], {
    cwd: serverDir,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      NODE_ENV: "production",
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      SAKU_DB_PATH: dbPath,
      NEXT_TELEMETRY_DISABLED: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  serverProcess.stderr?.on("data", (chunk) => {
    stderrLines.push(chunk.toString("utf8"));
    if (stderrLines.length > 40) stderrLines.shift();
  });

  serverProcess.on("exit", (code) => {
    if (serverReady && !shuttingDown && code !== 0 && mainWindow) {
      dialog.showErrorBox("Saku server stopped", stderrLines.join("") || `Exited with code ${code}`);
      app.quit();
    }
  });

  try {
    await waitForServer(url, serverProcess, stderrLines);
    serverReady = true;
  } catch (error) {
    // The window was closed while Saku was starting.
    if (shuttingDown) return;
    dialog.showErrorBox("Saku failed to start", error instanceof Error ? error.message : String(error));
    stopServer();
    app.quit();
    return;
  }

  if (window.isDestroyed()) return;
  window.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (targetUrl.startsWith(url)) {
      return { action: "allow" };
    }
    if (targetUrl.startsWith("http://") || targetUrl.startsWith("https://")) {
      void shell.openExternal(targetUrl);
    }
    return { action: "deny" };
  });

  try {
    await window.loadURL(url);
  } catch (error) {
    if (shuttingDown || window.isDestroyed()) return;
    throw error;
  }
  // Going back must not return to the start screen.
  window.webContents.navigationHistory.clear();
  setupUpdates(() => mainWindow);
}

app.whenReady().then(startApp);

app.on("before-quit", stopServer);

app.on("window-all-closed", () => {
  stopServer();
  app.quit();
});
