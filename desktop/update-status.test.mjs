import { EventEmitter } from "node:events";
import { beforeEach, expect, it, vi } from "vitest";
import status from "./update-status.cjs";

let updater, seen, updates;
beforeEach(() => {
  updater = Object.assign(new EventEmitter(), { checkForUpdates: vi.fn(async () => {}) });
  seen = [];
  updates = status.followUpdates(updater, (state) => seen.push(state));
});
const version = "0.15.0";

it("shows an automatic download from start to ready", () => {
  updater.emit("update-available", { version });
  updater.emit("download-progress", { percent: 45.7, transferred: 54, total: 120 });
  updater.emit("update-downloaded", { version });
  expect(seen).toEqual([
    { status: "downloading", version, percent: 0, transferred: 0, total: 0 },
    { status: "downloading", version, percent: 45, transferred: 54, total: 120 },
    { status: "ready", version },
  ]);
});

it("reports problems and no news only when the user asked", () => {
  updater.emit("update-not-available", {});
  updater.emit("error", new Error("offline"));
  expect(seen.map((state) => state.status)).toEqual(["idle", "idle"]);
  updates.check();
  updater.emit("error", new Error("offline"));
  updates.check();
  updater.emit("update-not-available", {});
  expect(seen.slice(2).map((state) => state.status)).toEqual(["checking", "error", "checking", "current"]);
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
});

it("starts one check at a time, and reports a download that was already running", () => {
  updates.check();
  updates.check();
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  updater.emit("update-not-available", {});
  updater.emit("update-available", { version });
  updates.check();
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  updater.emit("error", new Error("offline"));
  expect(updates.state()).toEqual({ status: "error" });
});

it("keeps a ready update through later checks, until a newer one is found", () => {
  updater.emit("update-available", { version });
  updater.emit("update-downloaded", { version });
  const ready = { status: "ready", version };
  updater.emit("update-available", { version });
  updater.emit("download-progress", { percent: 3, transferred: 1, total: 2 });
  updater.emit("error", new Error("offline"));
  updates.check();
  expect(updates.state()).toEqual(ready);
  expect(updater.checkForUpdates).not.toHaveBeenCalled();
  updater.emit("update-available", { version: "0.16.0" });
  expect(updates.state()).toMatchObject({ status: "downloading", version: "0.16.0" });
});
