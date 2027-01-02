const { app, BrowserWindow, dialog, ipcMain, Menu, net: web, screen, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { findServer, readServer, saveServer } = require("./connection.cjs");
const serverFlags = require("./server-flags.cjs");
const { setupUpdates } = require("./updates.cjs");

let mainWindow = null;
let shuttingDown = false;
/** The server started for the budget on this PC: its `process`, `url`, and a promise for when it is `ready`. */
let localServer = null;
/** The origin of the budget in the window, on this PC or on the user's server. */
let budgetOrigin = null;
/** Goes up each time something else is opened, so a slower earlier attempt can tell that it is outdated. */
let opening = 0;
/** What the connection screen shows, and the page to go back to. */
let connection = { problem: null, returnTo: null };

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
  const stopping = localServer;
  localServer = null;
  if (stopping && !stopping.process.killed) stopping.process.kill();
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
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  if (maximized) window.maximize();
  showSplash(window);

  const opensInBudget = (url) => URL.canParse(url) && new URL(url).origin === budgetOrigin;
  const openInBrowser = (url) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
  };
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (opensInBudget(url)) return { action: "allow" };
    openInBrowser(url);
    return { action: "deny" };
  });
  // Another website must not take the budget's place in the window.
  window.webContents.on("will-navigate", (event) => {
    if (opensInBudget(event.url)) return;
    event.preventDefault();
    openInBrowser(event.url);
  });
  const showUnreachable = (url) => {
    if (opensInBudget(url) && readServer(connectionFile())) showConnection(window, "unreachable");
  };
  window.webContents.on("did-fail-load", (_event, code, _description, url, isMainFrame) => {
    const aborted = code === -3;
    if (isMainFrame && !aborted) showUnreachable(url);
  });

  // A proxy such as Tailscale Serve still answers when Saku behind it has stopped.
  window.webContents.on("did-navigate", (_event, url, status) => {
    if (status >= 502 && status <= 504) showUnreachable(url);
  });
  // The budget's service worker answers with public/offline.html, which can't change the server.
  window.webContents.on("page-title-updated", (_event, title) => {
    if (title === "Saku offline") showUnreachable(window.webContents.getURL());
  });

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

const connectionFile = () => path.join(app.getPath("userData"), "connection.json");
const connectionPage = path.join(__dirname, "connection.html");

function showSplash(window) {
  // Opening the budget cancels this if it is still loading, which is fine.
  window.loadFile(path.join(__dirname, "splash.html")).catch(() => {});
}

/** Asks where the budget is, or with a `problem` says why the server can't be opened. */
function showConnection(window, problem = null) {
  opening++;
  const current = window.webContents.getURL();
  if (budgetOrigin && current.startsWith(`${budgetOrigin}/`)) connection.returnTo = problem ? null : current;
  connection.problem = problem;
  window.loadFile(connectionPage).catch(() => {});
}

function startLocalServer() {
  const serverDir = app.isPackaged
    ? path.join(process.resourcesPath, "app-server")
    : path.join(__dirname, "app-server");
  const serverEntry = path.join(serverDir, "server.js");
  if (!fs.existsSync(serverEntry)) {
    throw new Error(`Missing bundled server at:\n${serverEntry}\n\nRebuild the desktop app with "npm run desktop:build".`);
  }

  const userDataDir = app.getPath("userData");
  const dbPath = path.join(userDataDir, "budget.db");
  backupBeforeNewVersion(userDataDir, dbPath);

  return findAvailablePort(3211).then((port) => {
    if (shuttingDown) return null;
    const url = `http://127.0.0.1:${port}`;
    const stderrLines = [];
    const child = spawn(process.execPath, [...serverFlags, serverEntry], {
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
    child.stderr?.on("data", (chunk) => {
      stderrLines.push(chunk.toString("utf8"));
      if (stderrLines.length > 40) stderrLines.shift();
    });

    let ready = false;
    const started = { process: child, url, ready: waitForServer(url, child, stderrLines).then(() => { ready = true; }) };
    child.on("exit", (code) => {
      // It was stopped on purpose when it is no longer the current one.
      if (ready && localServer === started && !shuttingDown && code !== 0 && mainWindow) {
        dialog.showErrorBox("Saku server stopped", stderrLines.join("") || `Exited with code ${code}`);
        app.quit();
      }
    });
    localServer = started;
    return started;
  });
}

/** Opens the chosen budget. `checked` skips asking a server that has just answered. */
async function openBudget(window, { checked = false, page = null } = {}) {
  const attempt = ++opening;
  const outdated = () => attempt !== opening || shuttingDown || window.isDestroyed();
  const server = readServer(connectionFile());

  if (server) {
    stopServer();
    if (!checked) {
      showSplash(window);
      const { problem } = await findServer(server, web.fetch);
      if (outdated()) return;
      if (problem) {
        showConnection(window, problem);
        return;
      }
    }
    budgetOrigin = server;
  } else {
    try {
      if (!localServer) {
        showSplash(window);
        await startLocalServer();
      }
      const current = localServer;
      await current?.ready;
      if (outdated() || !current) return;
      budgetOrigin = current.url;
    } catch (error) {
      // The window was closed, or a server chosen, while Saku was starting.
      if (outdated()) return;
      dialog.showErrorBox("Saku failed to start", error instanceof Error ? error.message : String(error));
      app.quit();
      return;
    }
  }

  const target = page && URL.canParse(page) && new URL(page).origin === budgetOrigin ? page : budgetOrigin;
  try {
    await window.loadURL(target);
  } catch (error) {
    // A server that can't be opened is handled by did-fail-load.
    if (outdated() || server) return;
    throw error;
  }
  // Going back must not return to the start screen.
  if (!outdated()) window.webContents.navigationHistory.clear();
}

/** Only answers the named page in the main window, not a frame or another site. */
function handle(channel, isAllowed, action) {
  ipcMain.handle(channel, (event, ...values) => {
    const { senderFrame, sender } = event;
    if (!mainWindow || sender !== mainWindow.webContents || senderFrame !== sender.mainFrame || !isAllowed(senderFrame)) {
      throw new Error("Not allowed");
    }
    return action(mainWindow, ...values);
  });
}
const fromBudget = (frame) => budgetOrigin !== null && frame.origin === budgetOrigin;

function setupConnection() {
  const connectionUrl = pathToFileURL(connectionPage).href;
  const fromConnection = (frame) => frame.url === connectionUrl;

  handle("budget:server", fromBudget, () => readServer(connectionFile()));
  handle("budget:change", fromBudget, (window) => showConnection(window));
  handle("connection:state", fromConnection, () => ({ problem: connection.problem, server: readServer(connectionFile()) }));
  handle("connection:change", fromConnection, (window) => showConnection(window));
  handle("connection:back", fromConnection, (window) => void openBudget(window, { page: connection.returnTo }));
  handle("connection:open", fromConnection, async (window, address) => {
    const attempt = opening;
    let origin = null;
    if (address !== null) {
      const found = await findServer(String(address), web.fetch);
      if (found.problem) return found.problem;
      origin = found.origin;
    }
    // Cancelled while the server was being asked.
    if (attempt !== opening) return null;
    saveServer(connectionFile(), origin);
    connection.returnTo = null;
    void openBudget(window, { checked: true });
    return null;
  });

  const indonesian = app.getLocale().startsWith("id");
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: "Saku",
      submenu: [
        { label: indonesian ? "Pilih anggaran…" : "Choose budget…", click: () => mainWindow && showConnection(mainWindow) },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    { role: "editMenu" },
    { role: "viewMenu" },
    { role: "windowMenu" },
  ]));
}

async function startApp() {
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  setupConnection();
  const updates = setupUpdates(() => mainWindow, (channel, action) => handle(channel, fromBudget, action));
  mainWindow = createWindow();
  mainWindow.webContents.on("did-navigate", () => updates.pageChanged());
  await openBudget(mainWindow);
  updates.start();
}

app.whenReady().then(startApp);

app.on("before-quit", () => {
  shuttingDown = true;
  stopServer();
});

app.on("window-all-closed", () => {
  app.quit();
});
