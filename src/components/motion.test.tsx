// @vitest-environment jsdom
import { act } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { RollingMoney } from "./motion";

afterEach(() => { vi.unstubAllGlobals(); });

it("follows reduced motion only after the page has loaded, because the server can't know the setting", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const amount = <RollingMoney amount={12000} symbol="¥" decimals={0} />;
  const container = document.createElement("div");
  container.innerHTML = renderToString(amount);
  expect(container.querySelector(".rolling-money")).toBeTruthy();
  const onRecoverableError = vi.fn();
  const root = await act(async () => hydrateRoot(container, amount, { onRecoverableError }));
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(container.querySelector(".rolling-money")).toBeNull();
  expect(container.textContent).toBe("¥12,000");
  await act(async () => root.unmount());
});
