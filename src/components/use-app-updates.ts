"use client";

import { useEffect, useState } from "react";

/** `url` is the page that says what's new. `current` and `error` only follow a check the user asked for. */
export type AppUpdate = { url: string } & (
  | { status: "idle" | "checking" | "current" | "error" }
  | { status: "downloading"; version: string; percent: number; transferred: number; total: number }
  | { status: "ready"; version: string }
);
/** `update` is null in a copy that can't update itself, such as the portable one. */
export type AppUpdateState = { version: string; url: string; justUpdated: boolean; update: AppUpdate | null };
/** Set by the Windows app (desktop/preload.cjs). */
export type AppUpdates = {
  state: () => Promise<AppUpdateState>;
  onChange: (listener: (update: AppUpdate) => void) => () => void;
  check: () => Promise<void>;
  restart: () => Promise<void>;
  seen: () => Promise<void>;
};

/** The Windows app's own version and update. Null in a browser, and in an app from before it could tell. */
export function useAppUpdates() {
  const [state, setState] = useState<AppUpdateState | null>(null);
  useEffect(() => {
    const updates = window.sakuDesktop?.updates;
    if (!updates) return;
    let current = true;
    const read = () => updates.state().then((next) => { if (current) setState(next); }, console.error);
    void read();
    const stop = updates.onChange((update) => setState((previous) => previous && { ...previous, update }));
    return () => { current = false; stop(); };
  }, []);
  return state;
}
