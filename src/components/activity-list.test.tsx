// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ActivityList, type ActivityRow } from "./activity-list";
import { BudgetActivityDrawer } from "./budget-activity-drawer";

const server = vi.hoisted(() => ({ applyChange: vi.fn(async (_previous: unknown, _form: FormData) => ({ success: true })), back: vi.fn() }));
const router = { back: server.back, refresh: vi.fn() };
vi.mock("@/app/actions", () => ({ applyChange: server.applyChange }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
});
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); });

type Props = Parameters<typeof ActivityList>[0];
const entry = { id: "market", accountId: "bank", amount: -1200, date: "2026-12-20", payeeId: null, categoryId: "food", notes: "weekly", status: "uncleared",
  kind: "regular", parentTransactionId: null, isSplitParent: false, transferTransactionId: null };
const split = { ...entry, id: "aeon", amount: -900, categoryId: null, notes: "aeon", isSplitParent: true };
const account = { id: "bank", name: "Bank", closed: false, onBudget: true };
const data = { accounts: [account], payees: [], payeeRules: {}, categoryGroups: [{ id: "daily", name: "Daily", hidden: false }],
  categories: [["food", "Food"], ["care", "Care"]].map(([id, name]) => ({ id, name, groupId: "daily", hidden: false })),
  entries: [entry, split, { ...split, id: "a", amount: -400, categoryId: "food", notes: "", parentTransactionId: "aeon", isSplitParent: false },
    { ...split, id: "b", amount: -500, categoryId: "care", notes: "", parentTransactionId: "aeon", isSplitParent: false }] } as unknown as Props["data"];
const row = (id: string, more: Partial<ActivityRow> = {}): ActivityRow =>
  ({ id, date: "2026-12-20", payeeName: id, notes: "", accountName: "Bank", categoryName: "Food", amount: -400, parentTransactionId: null, ...more });
const rows = [row("market"), row("a", { payeeName: "Aeon", parentTransactionId: "aeon" })];
const list = (items = rows) => <BudgetActivityDrawer><ActivityList rows={items} data={data}
  accountGroups={[{ label: "", accounts: [account] }] as unknown as Props["accountGroups"]} today="2026-12-24" symbol="¥" decimals={0} /></BudgetActivityDrawer>;
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(500); });
const dialog = () => screen.queryByRole("dialog", { name: "Edit transaction" });

describe("the transactions behind a budget amount", () => {
  it("opens one from its row, and closes the form after saving even when it left the list", async () => {
    const view = render(list());
    fireEvent.click(screen.getByText("market"));
    fireEvent.change(screen.getByRole("textbox", { name: "Amount" }), { target: { value: "1500" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    view.rerender(list([]));
    await settle();
    const [, form] = server.applyChange.mock.calls[0]!;
    expect(Object.fromEntries(form)).toMatchObject({ operation: "ledger", id: "market", amount: "-1500", categoryId: "food" });
    expect(dialog()).toBeNull();
    expect(screen.getByText("No activity recorded in this cycle.")).toBeTruthy();
    expect(server.back).not.toHaveBeenCalled();
  });

  it("opens the whole transaction from a part of a split", () => {
    render(list());
    fireEvent.click(screen.getByRole("button", { name: /^Edit Aeon/ }));
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Amount" }).value).toBe("900");
    expect(screen.getAllByRole("combobox", { name: /^Split \d Category$/ })).toHaveLength(2);
  });

  it("closes only the form with Escape, then the list", async () => {
    render(list());
    fireEvent.click(screen.getByText("market"));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Amount" }), { key: "Escape" });
    await settle();
    expect(dialog()).toBeNull();
    expect(server.back).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "Escape" });
    await settle();
    expect(server.back).toHaveBeenCalledOnce();
  });
});
