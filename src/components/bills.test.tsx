// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { FormState } from "@/app/actions";
import type { Bill } from "@/domain/bills";

const server = vi.hoisted(() => ({ applyChange: vi.fn<(state: FormState, form: FormData) => Promise<FormState>>() }));
vi.mock("@/app/actions", () => ({ applyChange: server.applyChange }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

import { Bills } from "./bills";
import { CashPlanControl } from "./forecast-controls";

const bill = (title: string, dueDate: string, amount: number, status: Bill["status"] = "open"): Bill =>
  ({ key: title + dueDate, source: "recurring", id: title, accountId: "bank", accountName: "Bank", title, dueDate, dueDateEnd: null, amount, status });
const settle = (time = 1000) => act(async () => { await vi.advanceTimersByTimeAsync(time); });
const open = () => render(<Bills symbol="¥" decimals={0} today="2026-12-17" firstMonth="2025-12" lastMonth="2027-01" paydays={["2026-12-25", "2027-01-25"]}
  plans={[]} schedules={[]} categoryList={[]} logos={{}} linkable={{}} bills={[
    bill("Water", "2026-12-10", 30, "overdue"), bill("Net", "2026-12-15", 40, "paid"), bill("Rent", "2026-12-28", 800), bill("Power", "2026-12-28", 72),
    bill("Gym", "2027-01-05", 70),
  ]} />);
const names = () => within(screen.getByRole("list")).getAllByRole("listitem").map((item) => item.querySelector("strong")!.textContent);
const go = (label: string) => fireEvent.click(screen.getByRole("button", { name: label }));

beforeAll(() => { HTMLDialogElement.prototype.showModal = function () { this.open = true; }; });
beforeEach(() => { vi.useFakeTimers(); server.applyChange.mockReset().mockResolvedValue({ success: true }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it("turns the page to the next month and shows its bills and total at once", async () => {
  const { container } = open();
  expect(screen.getByText("Remaining this month")).toBeTruthy();
  go("Next month");
  expect(container.querySelectorAll(".flip-strip")).toHaveLength(10);
  expect(names()).toEqual(["Gym"]);
  expect(screen.getByText("Due in January")).toBeTruthy();
  await settle();
  expect(container.querySelector(".flip-strip")).toBeNull();
  expect(screen.getByRole("heading", { name: "January 2027" })).toBeTruthy();
});

it("skips ahead on fast presses and stops at the last month", async () => {
  const { container } = open();
  const calendar = screen.getByRole("group", { name: /Bill calendar/ });
  fireEvent.keyDown(calendar, { key: "ArrowLeft" });
  await settle(100);
  fireEvent.keyDown(calendar, { key: "ArrowRight" });
  fireEvent.keyDown(calendar, { key: "ArrowRight" });
  fireEvent.keyDown(calendar, { key: "ArrowRight" });
  expect(container.querySelectorAll(".flip-sheet")).toHaveLength(1);
  await settle();
  expect(screen.getByRole("heading", { name: "January 2027" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Next month" }).getAttribute("aria-disabled")).toBe("true");
});

it("changes month on a sideways swipe but not on a vertical one", () => {
  open();
  const calendar = screen.getByRole("group", { name: /Bill calendar/ });
  const swipe = (x: number, y: number) => {
    fireEvent(calendar, new MouseEvent("pointerdown", { bubbles: true, clientX: 200, clientY: 200 }));
    fireEvent(calendar, new MouseEvent("pointerup", { bubbles: true, clientX: 200 + x, clientY: 200 + y }));
  };
  swipe(-60, 120);
  expect(screen.getByText("Remaining this month")).toBeTruthy();
  swipe(-90, 10);
  expect(screen.getByText("Due in January")).toBeTruthy();
});

it("narrows the list to a day and back", () => {
  open();
  expect(names()).toEqual(["Water", "Rent", "Power"]);
  go("Monday, December 28: Rent, Power");
  expect(names()).toEqual(["Rent", "Power"]);
  go("Tuesday, December 15: Net (done)");
  expect(screen.getByRole("img", { name: "Paid" })).toBeTruthy();
  go("Show all");
  expect(names()).toHaveLength(3);
});

it("records a bill through the same form as the forecast", async () => {
  open();
  go("Mark as paid: Water");
  const dialog = screen.getByRole("dialog", { name: "Water" });
  expect(within(dialog).getByLabelText<HTMLInputElement>("Actual amount").value).toBe("30");
  fireEvent.click(within(dialog).getByRole("button", { name: "Record in ledger" }));
  await settle();
  expect(server.applyChange.mock.calls.map(([, form]) => Object.fromEntries(form)))
    .toMatchObject([{ operation: "recurring-resolve", id: "Water", dueDate: "2026-12-10", date: "2026-12-17", amount: "30" }]);
});

it("asks which account a new bill is paid from, once", () => {
  const { container } = render(<CashPlanControl accountId="bank" accountGroups={[{ id: "", label: "", accounts: [{ id: "bank", name: "Bank", closed: false }] }]}
    today="2026-12-17" symbol="¥" decimals={0} categories={[]} trigger="One-off bill" />);
  go("Schedule payment or income");
  expect(container.ownerDocument.querySelectorAll('[name="accountId"]')).toHaveLength(1);
  expect(screen.getByRole("combobox", { name: "Account" })).toBeTruthy();
});

it("marks payday with a banknote tile distinct from today and includes Today in the legend", () => {
  const { container } = open();
  expect(container.querySelector(".month-day.payday .month-payday-tile")).toBeTruthy();
  expect(container.querySelector(".bills-legend .legend-payday")).toBeTruthy();
  expect(container.querySelector(".bills-legend .legend-today")?.textContent).toBe("17");
});
