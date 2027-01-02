// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { BudgetManage } from "./budget-manage";

const router = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/app/actions", () => ({ applyChange: vi.fn() }));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});
afterEach(cleanup);

const names = () => [...document.querySelectorAll("[role=menu] button")].map((item) => item.textContent);
const openMenu = () => fireEvent.click(screen.getByRole("button", { name: "Manage" }));

describe("Budget Manage menu", () => {
  it("offers every budget action and opens the chosen form", () => {
    render(<BudgetManage density="compact" groups={[{ id: "g", name: "Home" }]} shortcutCycleId={1} reportHref="/analytics?cycle=2027-01"
      hiddenLink={{ href: "/?hidden=1", label: "Show hidden (2)" }} />);
    openMenu();
    expect(names()).toEqual(["Add category", "Add group", "Budget shortcuts", "Cycle report", "Show hidden (2)", "Compact rows"]);
    expect(screen.getByRole("menuitemcheckbox", { name: "Compact rows" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("menuitem", { name: "Add category" }));
    expect(screen.getByRole("dialog", { name: "New category" })).toBeTruthy();
  });

  it("opens the cycle report", () => {
    render(<BudgetManage density="compact" groups={[]} reportHref="/analytics?cycle=2027-01" />);
    openMenu();
    expect(names()).toEqual(["Add group", "Cycle report", "Compact rows"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Cycle report" }));
    expect(router.push).toHaveBeenCalledWith("/analytics?cycle=2027-01");
  });

  it("closes when the button is pressed again", () => {
    render(<BudgetManage density="compact" />);
    const button = screen.getByRole("button", { name: "Manage" });
    fireEvent.click(button);
    fireEvent.pointerDown(button);
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });
});
