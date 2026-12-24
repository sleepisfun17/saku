// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { FormState } from "@/app/actions";

const server = vi.hoisted(() => ({ applyChange: vi.fn<(state: FormState, form: FormData) => Promise<FormState>>() }));
vi.mock("@/app/actions", () => ({ applyChange: server.applyChange }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

import { RecurringCashControl } from "./forecast-controls";

const schedule = { id: "power", accountId: "bank", title: "Power", startDate: "2027-01-20", endDate: null, amount: -15000, categoryId: "power" as string | null,
  interval: "monthly" as const, windowDays: 5, businessDayRule: "exact" as const, active: true, monthAmounts: { 2: -9000 } as Record<number, number> };
const open = (changes: Partial<typeof schedule> = {}) => {
  render(<RecurringCashControl accountId="bank" today="2026-12-24" symbol="¥" decimals={0} categories={[{ id: "power", name: "Power", isIncome: false }]}
    schedule={{ ...schedule, ...changes }} />);
  fireEvent.click(screen.getByRole("button", { name: "Edit Power" }));
};
const box = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const answer = (bills: { month: string; amount: number }[]) => vi.stubGlobal("fetch", vi.fn(async () => Response.json({ bills })));
const fillIn = () => act(async () => { fireEvent.click(screen.getByRole("button", { name: "Fill from past bills" })); });

beforeAll(() => { HTMLDialogElement.prototype.showModal = function () { this.open = true; }; });
beforeEach(() => { server.applyChange.mockReset().mockResolvedValue({ success: true }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("fills months, adjusts older bills, and leaves a typed amount alone", async () => {
  answer([{ month: "2025-12", amount: 10000 }, { month: "2026-01", amount: 15010 }, { month: "2026-02", amount: 9500 }, { month: "2026-12", amount: 15000 }]);
  open();
  expect(box("February").value).toBe("9000");
  await fillIn();
  expect([box("January").value, box("February").value, box("March").value, box("December").value]).toEqual(["15010", "9500", "", "15000"]);
  // The year before, the latest bill, and how far December's amount is from it.
  const paid = (month: string) => box(month).getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)!.textContent);
  expect([paid("December"), paid("January"), paid("March")]).toEqual([["¥10,000 2025", "¥15,000 2026"], ["–", "¥15,010 2026"], ["–", "–"]]);

  fireEvent.change(box("February"), { target: { value: "14000" } });
  const select = screen.getByRole("combobox", { name: "Household changed in" });
  fireEvent.click(select);
  await act(async () => { fireEvent.mouseDown(screen.getByRole("option", { name: "May 2026" })); });
  expect(box("Adjust older bills by (%)").value).toBe("50");
  expect([box("January").value, box("February").value, box("December").value]).toEqual(["22600", "14000", "15000"]);
  expect(paid("January")[1]).toBe("¥15,010 2026");
  expect(screen.getByText("+51%")).toBeTruthy();
  expect(screen.getByText(/changed by about \+50%/)).toBeTruthy();

  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save schedule" })); });
  const form = server.applyChange.mock.calls[0]![1];
  expect([form.get("byMonth"), form.get("amount"), form.get("monthAmount1"), form.get("monthAmount2"), form.get("monthAmount3")])
    .toEqual(["on", "15000", "22600", "14000", ""]);
});

it("shows past bills on opening without changing the amounts", async () => {
  answer([{ month: "2026-02", amount: 9500 }]);
  open();
  expect(await screen.findByText("Latest bill")).toBeTruthy();
  expect(box("February").value).toBe("9000");
  expect(screen.queryByRole("combobox", { name: "Household changed in" })).toBeNull();
});

it("rounds amounts up from what they were, and back again", () => {
  open({ monthAmounts: { 1: -22510, 2: -9010 } });
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const values = () => [box("January").value, box("February").value, box("March").value];
  press("¥1,000");
  expect(values()).toEqual(["23000", "10000", ""]);
  press("¥100");
  expect(values()).toEqual(["22600", "9100", ""]);
  fireEvent.change(box("February"), { target: { value: "8123" } });
  press("Exact");
  expect(values()).toEqual(["22510", "8123", ""]);
});

it("shows only the months a 2-month bill falls in", () => {
  open({ interval: "bimonthly" as never });
  expect(screen.queryByLabelText("January")).toBeTruthy();
  expect(screen.queryByLabelText("February")).toBeNull();
});

it("needs a category, and says when nothing or no answer came back", async () => {
  open({ categoryId: null });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Fill from past bills" }).disabled).toBe(true);
  cleanup();
  answer([]);
  open();
  await fillIn();
  expect(screen.getByText(/No payments found/)).toBeTruthy();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
  await fillIn();
  expect(screen.getByText(/Couldn't read/)).toBeTruthy();
  expect(box("February").value).toBe("9000");
});

it("says how much to set aside each payday, as amounts are typed", () => {
  open();
  // Eleven months at 15,000 and one at 9,000.
  expect(screen.getByText("Set aside ¥14,500 each payday to cover the year")).toBeTruthy();
  expect(screen.getByText(/comes to ¥174,000/)).toBeTruthy();
  fireEvent.change(box("January"), { target: { value: "20000+4000" } });
  expect(screen.getByText(/comes to ¥183,000/)).toBeTruthy();
  fireEvent.change(box("Usual amount"), { target: { value: "" } });
  expect(screen.queryByText(/each payday to cover/)).toBeNull();
});
