// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "@/i18n/client";
import { UpdateCheck } from "./update-check";
import { UpdateNotice } from "./update-notice";
import type { AppUpdate, AppUpdateState } from "./use-app-updates";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const url = "https://example.com/release";
let send: (update: AppUpdate) => void;

async function open(children: React.ReactNode, app?: Partial<AppUpdateState>, server: string | null = null) {
  const updates = {
    state: vi.fn(async () => ({ version: "0.15.0", url, justUpdated: false, update: { status: "idle" as const, url }, ...app })),
    onChange: (listener: (update: AppUpdate) => void) => { send = listener; return () => {}; },
    check: vi.fn(async () => {}), restart: vi.fn(async () => {}), seen: vi.fn(async () => {}),
  };
  if (app) window.sakuDesktop = { server: async () => server, change: async () => {}, updates };
  await act(async () => { render(<LocaleProvider initialLocale="en" dateFormat="yyyy/MM/dd">{children}</LocaleProvider>); });
  return updates;
}
afterEach(() => { cleanup(); delete window.sakuDesktop; document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("the Windows app's update", () => {
  it("shows nothing in a browser or without an update", async () => {
    await open(<UpdateNotice />);
    expect(document.querySelector(".update-notice")).toBeNull();
    cleanup();
    await open(<UpdateNotice />, {});
    expect(document.querySelector(".update-notice")).toBeNull();
  });

  it("shows the download, then restarts, asking first when a transaction isn't saved", async () => {
    const updates = await open(<><UpdateNotice /><p data-unsaved /></>, {});
    act(() => send({ status: "downloading", version: "0.16.0", percent: 45, transferred: 54e6, total: 120e6, url }));
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("45");
    act(() => send({ status: "ready", version: "0.16.0", url }));
    fireEvent.click(screen.getByRole("button", { name: "Restart to update" }));
    expect(updates.restart).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Restart anyway" }));
    expect(updates.restart).toHaveBeenCalledOnce();
  });

  it("says once that it was updated", async () => {
    const updates = await open(<UpdateNotice />, { justUpdated: true });
    expect(screen.getByText("Updated to 0.15.0")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(updates.seen).toHaveBeenCalledOnce();
    expect(screen.queryByText("Updated to 0.15.0")).toBeNull();
  });
});

describe("Version & Updates", () => {
  it("shows the app's and the server's version, and lets the app download", async () => {
    const updates = await open(<UpdateCheck currentVersion="0.14.0" />, {}, "https://home:7443");
    expect(screen.getByText("This app: 0.15.0")).toBeTruthy();
    expect(screen.getByText("Your server: 0.14.0")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Check for updates" }));
    expect(updates.check).toHaveBeenCalledOnce();
    act(() => send({ status: "error", url }));
    expect(screen.getByRole("alert").textContent).toContain("Couldn't get the update");
  });

  const answer = (latestVersion: string) => vi.stubGlobal("fetch", vi.fn(async () =>
    Response.json({ status: "update_available", currentVersion: "0.14.0", latestVersion, releaseUrl: url })));
  const press = () => act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check for updates" })); });

  it("only links to the release in a browser", async () => {
    answer("0.15.0");
    await open(<UpdateCheck currentVersion="0.14.0" />);
    expect(screen.queryByText(/This app/)).toBeNull();
    await press();
    expect(screen.getByRole("link", { name: "Open release page" }).getAttribute("href")).toBe(url);
  });

  it("compares the portable app's own version, not the server's", async () => {
    answer("0.15.0");
    await open(<UpdateCheck currentVersion="0.14.0" />, { update: null }, "https://home:7443");
    await press();
    expect(screen.getByText("You're on the latest version (0.15.0).")).toBeTruthy();
  });
});
