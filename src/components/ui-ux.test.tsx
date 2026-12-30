// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Combobox } from "./combobox";
import { CustomSelect } from "./custom-select";
import { DateField } from "./date-field";
import { Field, FormModal } from "./forms";
import { HelpTip } from "./help-tip";
import { ResetBudget } from "./reset-budget";
import { ThemeControl } from "./theme-control";

const router = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(500); });

describe("Modal UX", () => {
  it("keeps backdrop dismissal working after clicking whitespace and restores focus on close", async () => {
    render(
      <FormModal title="Sample modal" trigger="Open sample">
        {() => <Field label="Name"><input /></Field>}
      </FormModal>,
    );
    const opener = screen.getByRole("button", { name: "Open sample" });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Sample modal" });

    // Clicking the modal header should not disable backdrop dismissal.
    fireEvent.pointerDown(screen.getByRole("heading", { name: "Sample modal" }));
    fireEvent.click(screen.getByRole("heading", { name: "Sample modal" }));
    fireEvent.pointerDown(dialog);
    fireEvent.click(dialog);
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});

describe("CustomSelect keyboard accessibility", () => {
  const options = [
    { value: "cash", label: "Cash" },
    { value: "paypay", label: "PayPay" },
    { value: "shizugin", label: "ShizuGin" },
    { value: "wise", label: "Wise" },
  ];

  it("tracks aria-activedescendant, supports Home/End, and supports typeahead", () => {
    const onChange = vi.fn();
    render(<CustomSelect ariaLabel="Account" value="cash" options={options} onChange={onChange} />);
    const trigger = screen.getByRole("combobox", { name: "Account" });

    // Closed typeahead selects immediately.
    fireEvent.keyDown(trigger, { key: "w" });
    expect(onChange).toHaveBeenCalledWith("wise");

    // Open with ArrowDown, jump with End/Home, and verify aria-activedescendant.
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    const initialActive = trigger.getAttribute("aria-activedescendant");
    expect(initialActive).toBeTruthy();
    expect(document.getElementById(initialActive!)?.textContent).toBe("Cash");

    fireEvent.keyDown(trigger, { key: "End" });
    const endActive = trigger.getAttribute("aria-activedescendant");
    expect(document.getElementById(endActive!)?.textContent).toBe("Wise");

    fireEvent.keyDown(trigger, { key: "Home" });
    const homeActive = trigger.getAttribute("aria-activedescendant");
    expect(document.getElementById(homeActive!)?.textContent).toBe("Cash");

    // Typeahead while open highlights matching option without closing until Enter.
    fireEvent.keyDown(trigger, { key: "s" });
    const typedActive = trigger.getAttribute("aria-activedescendant");
    expect(document.getElementById(typedActive!)?.textContent).toBe("ShizuGin");
    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(onChange).toHaveBeenLastCalledWith("shizugin");
  });
});

describe("Combobox fixed positioning and ARIA", () => {
  it("positions its listbox fixed and updates aria-activedescendant", () => {
    render(
      <Combobox
        ariaLabel="Category"
        value=""
        displayValue=""
        groups={[{ label: "Daily", options: [{ value: "food", label: "Food" }, { value: "rent", label: "Rent" }] }]}
        onSelect={() => {}}
      />,
    );
    const input = screen.getByRole("combobox", { name: "Category" });
    fireEvent.focus(input);
    const listbox = screen.getByRole("listbox", { name: "Category" });
    expect(listbox.style.position).toBe("fixed");
    const firstId = input.getAttribute("aria-activedescendant");
    expect(document.getElementById(firstId!)?.textContent).toBe("Food");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    const secondId = input.getAttribute("aria-activedescendant");
    expect(document.getElementById(secondId!)?.textContent).toBe("Rent");
  });
});

describe("ThemeControl keyboard navigation", () => {
  it("navigates options with arrows and returns focus on Escape", async () => {
    render(<ThemeControl />);
    const trigger = screen.getByRole("button", { name: /Appearance/ });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    const listbox = screen.getByRole("listbox", { name: "Appearance" });
    const systemOpt = screen.getByRole("option", { name: "System" });
    const darkOpt = screen.getByRole("option", { name: "Dark" });
    expect(document.activeElement).toBe(systemOpt);
    fireEvent.keyDown(listbox, { key: "End" });
    expect(document.activeElement).toBe(darkOpt);
    fireEvent.keyDown(listbox, { key: "Escape" });
    await settle();
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

describe("HelpTip and DateField accessibility", () => {
  it("uses a non-modal dialog popover for HelpTip so links are reachable", () => {
    render(<HelpTip topic="rollover" />);
    const button = screen.getByRole("button", { name: "What is this?" });
    fireEvent.click(button);
    const popover = screen.getByRole("dialog", { name: "What is this?" });
    expect(button.getAttribute("aria-controls")).toBe(popover.id);
    expect(screen.getByRole("link")).toBeTruthy();
  });

  it("keeps the DateField calendar button in keyboard tab order", () => {
    render(<DateField defaultValue="2026-12-24" />);
    const calButton = screen.getByRole("button", { name: "Open calendar" });
    expect(calButton.getAttribute("tabindex")).toBeNull();
  });
});

describe("ResetBudget affordances", () => {
  it("uses CustomSelect and danger styling for the destructive reset action", () => {
    render(<ResetBudget locale="en" />);
    expect(screen.getByRole("combobox", { name: "Reset option" })).toBeTruthy();
    const submit = screen.getByRole("button", { name: "Reset this budget" });
    expect(submit.className).toContain("danger");
  });
});
