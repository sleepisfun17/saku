// Keeps the desktop app up to date from the project's GitHub Releases.
//
// - Installed copy (NSIS): electron-updater downloads a new release in the background, then asks to
//   restart. "Later" installs it the next time Saku quits.
// - Portable copy: it cannot replace itself, so it shows once per version that a new release exists
//   and offers to open the download page.
//
// Testing hooks: SAKU_UPDATE_FEED points the installed-copy updater at a generic feed (a folder
// served over HTTP with latest.yml), and SAKU_UPDATE_RELEASES_API replaces the GitHub API URL used
// by the portable check.
const { app, dialog, net, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const repository = "sleepisfun17/saku";
const releasesPage = `https://github.com/${repository}/releases`;
const latestReleaseApi = `https://api.github.com/repos/${repository}/releases/latest`;
const firstCheckDelay = 10_000;
const checkInterval = 6 * 60 * 60 * 1000;

function parseVersion(version) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(version).trim());
  return match ? match.slice(1).map(Number) : null;
}

/** Positive when `a` is newer than `b`; 0 when equal or either is not a plain x.y.z version. */
function compareVersions(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return 0;
  for (let index = 0; index < 3; index++) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return 0;
}

function showMessage(getWindow, options) {
  const window = getWindow();
  return window && !window.isDestroyed() ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options);
}

function setupInstalledUpdates(getWindow) {
  const { autoUpdater } = require("electron-updater");
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = { info() {}, warn: console.warn, error: console.error, debug() {} };
  if (process.env.SAKU_UPDATE_FEED) {
    autoUpdater.setFeedURL({ provider: "generic", url: process.env.SAKU_UPDATE_FEED });
  }

  let promptedVersion = null;
  autoUpdater.on("update-downloaded", async ({ version }) => {
    if (promptedVersion === version) return;
    promptedVersion = version;
    const { response } = await showMessage(getWindow, {
      type: "info",
      title: "Saku update",
      message: `Saku ${version} is ready to install.`,
      detail: "Restart now to update. If you choose Later, the update installs the next time you close Saku.",
      buttons: ["Restart now", "Later"],
      defaultId: 0,
      cancelId: 1,
    });
    // Silent install, then start the new version. before-quit stops the local server first.
    if (response === 0) setImmediate(() => autoUpdater.quitAndInstall(true, true));
  });
  // Being offline or rate-limited must never interrupt budgeting.
  autoUpdater.on("error", (error) => console.error("Saku update check failed:", error?.message ?? error));

  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, firstCheckDelay);
  setInterval(check, checkInterval);
}

async function notifyPortableUpdate(getWindow) {
  const statePath = path.join(app.getPath("userData"), "update-state.json");
  let state = {};
  try {
    state = JSON.parse(fs.readFileSync(statePath, "utf8"));
  } catch {
    // No saved state yet.
  }
  try {
    const response = await net.fetch(process.env.SAKU_UPDATE_RELEASES_API || latestReleaseApi, {
      headers: { accept: "application/vnd.github+json", "user-agent": "Saku-desktop" },
    });
    if (!response.ok) return;
    const release = await response.json();
    const latest = String(release.tag_name ?? "").replace(/^v/, "");
    if (compareVersions(latest, app.getVersion()) <= 0 || state.notifiedVersion === latest) return;
    fs.writeFileSync(statePath, JSON.stringify({ ...state, notifiedVersion: latest }));
    const pageUrl = typeof release.html_url === "string" && release.html_url.startsWith(`${releasesPage}/`)
      ? release.html_url
      : `${releasesPage}/latest`;
    const { response: choice } = await showMessage(getWindow, {
      type: "info",
      title: "Saku update",
      message: `Saku ${latest} is available.`,
      detail: `You're using ${app.getVersion()}. The portable app can't update itself: download the new portable file, or install Saku to get updates automatically. Your budget stays in place either way.`,
      buttons: ["Open download page", "Later"],
      defaultId: 0,
      cancelId: 1,
    });
    if (choice === 0) await shell.openExternal(pageUrl);
  } catch (error) {
    console.error("Saku update check failed:", error?.message ?? error);
  }
}

function setupUpdates(getWindow) {
  const testing = Boolean(process.env.SAKU_UPDATE_FEED || process.env.SAKU_UPDATE_RELEASES_API);
  if (!app.isPackaged && !testing) return;
  if (process.env.PORTABLE_EXECUTABLE_FILE || process.env.SAKU_UPDATE_RELEASES_API) {
    setTimeout(() => void notifyPortableUpdate(getWindow), firstCheckDelay);
    return;
  }
  setupInstalledUpdates(getWindow);
}

module.exports = { compareVersions, setupUpdates };
