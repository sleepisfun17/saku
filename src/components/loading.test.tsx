// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const url = vi.hoisted(() => ({ path: "/", query: "" }));
vi.mock("next/navigation", () => ({ usePathname: () => url.path, useSearchParams: () => new URLSearchParams(url.query) }));
const plot = vi.hoisted(() => ({ fails: false, loads: 0 }));
vi.mock("./cash-chart-plot", () => ({
  get default() {
    plot.loads += 1;
    if (plot.fails) throw new Error("chunk");
    return ({ data }: { data: unknown[] }) => <p>drawn {data.length}</p>;
  },
}));

import { CashChart } from "./cash-chart";
import { PageProgress, showPageProgress } from "./page-progress";

const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
beforeEach(() => { vi.useFakeTimers(); window.history.replaceState(null, "", "/"); Object.assign(url, { path: "/", query: "" }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("the bar for slow pages", () => {
  const bar = () => screen.queryByRole("progressbar", { name: "Loading page…" });
  // Next.js links prevent the browser's navigation; plain ones don't.
  const view = () => <>
    <PageProgress />
    <a href="/ledger" onClick={(event) => event.preventDefault()}><span>Transactions</span></a>
    <a href="#top" onClick={(event) => event.preventDefault()}>Budget</a>
    <a href="#file">Download</a>
  </>;
  const arrive = (rerender: (ui: React.ReactElement) => void, path: string) => {
    window.history.replaceState(null, "", path);
    url.path = path;
    rerender(view());
  };

  it("runs until that page is on screen", () => {
    const { rerender } = render(view());
    fireEvent.click(screen.getByText("Transactions"));
    expect(bar()).not.toBeNull();
    arrive(rerender, "/ledger");
    expect(bar()).toBeNull();
    arrive(rerender, "/");
    expect(bar()).toBeNull();
  });

  it("ignores links the browser handles, and stops when the current page is chosen again", () => {
    render(view());
    fireEvent.click(screen.getByText("Download"));
    expect(bar()).toBeNull();
    fireEvent.click(screen.getByText("Transactions"));
    expect(bar()).not.toBeNull();
    fireEvent.click(screen.getByText("Budget"));
    expect(bar()).toBeNull();
  });

  it("shows for pages opened from a menu", () => {
    render(view());
    act(() => showPageProgress("/forecast?account=bank"));
    expect(bar()).not.toBeNull();
  });
});

describe("the Reports chart", () => {
  let reveal: () => void;
  beforeEach(() => {
    Object.assign(plot, { fails: false, loads: 0 });
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) { reveal = () => callback([{ isIntersecting: true }]); }
      observe() {}
      disconnect() {}
    });
  });
  const chart = <CashChart label="By cycle" symbol="¥" decimals={0} data={[{ date: "2026-12-24", income: 1, spending: 1, utang: 0 }]} />;
  const show = () => act(async () => { reveal(); await vi.dynamicImportSettled(); });

  it("loads only once it is about to be seen", async () => {
    render(chart);
    await wait(1000);
    expect(plot.loads).toBe(0);
    expect(screen.getByRole("group", { name: "By cycle" }).textContent).toBe("Loading chart…");
    await show();
    expect(screen.getByText("drawn 1")).toBeTruthy();
  });

  it("offers another try when it can't be loaded", async () => {
    plot.fails = true;
    render(chart);
    await show();
    expect(screen.getByRole("alert").textContent).toContain("The chart didn't load.");
    plot.fails = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await show();
    expect(screen.getByText("drawn 1")).toBeTruthy();
  });
});
