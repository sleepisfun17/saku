// What the pages know about an update. Works with electron-updater's events but has no Electron of its own, so it can be tested.

/** Follows `updater` and calls `changed` with each new status. Automatic checks that fail stay quiet; ones the user asked for don't. */
function followUpdates(updater, changed) {
  let state = { status: "idle" };
  let asked = false;
  const set = (next) => {
    state = next;
    changed(state);
  };
  /** An update that is ready stays ready while Saku looks for a newer one. */
  const isReady = (version = state.version) => state.status === "ready" && state.version === version;

  updater.on("update-available", ({ version }) => {
    if (!isReady(version)) set({ status: "downloading", version, percent: 0, transferred: 0, total: 0 });
  });
  updater.on("download-progress", ({ percent, transferred, total }) => {
    if (state.status !== "downloading") return;
    set({ ...state, percent: Math.max(0, Math.min(100, Math.floor(percent) || 0)), transferred, total });
  });
  updater.on("update-not-available", () => {
    if (!isReady()) set({ status: asked ? "current" : "idle" });
    asked = false;
  });
  updater.on("update-downloaded", ({ version }) => {
    asked = false;
    if (!isReady(version)) set({ status: "ready", version });
  });
  updater.on("error", () => {
    if (!isReady()) set({ status: asked ? "error" : "idle" });
    asked = false;
  });

  return {
    state: () => state,
    /** Checks because the user asked. One that is already running is only marked, so its result gets shown. */
    check() {
      if (isReady()) return;
      const running = asked || state.status === "downloading";
      asked = true;
      if (running) return;
      set({ status: "checking" });
      // A failed check also arrives as an "error" event.
      updater.checkForUpdates().catch(() => {});
    },
  };
}

module.exports = { followUpdates };
