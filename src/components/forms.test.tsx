// @vitest-environment jsdom
import { act, cleanup, createEvent, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FormState } from "@/app/actions";
import type { ledgerWorkspace } from "@/db/ledger";

const server = vi.hoisted(() => ({ applyChange: vi.fn<(state: FormState, form: FormData) => Promise<FormState>>() }));
vi.mock("@/app/actions", () => ({ applyChange: server.applyChange }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { DateField } from "./date-field";
import { ActionForm, Field, Modal } from "./forms";
import { InlineEntryRow } from "./ledger/inline-entry-row";
import { Ledger } from "./ledger/ledger";
import { QuickTransactionForm } from "./quick-transaction-form";
import { PayeeRuleForm } from "./settings-controls";

const sent = () => server.applyChange.mock.calls.map(([, form]) => Object.fromEntries(form));
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(1000); });
const account = { id: "bank", name: "Bank", type: "checking", onBudget: true, closed: false } as ReturnType<typeof ledgerWorkspace>["accounts"][number];
const accountGroups = [{ label: "", accounts: [account] }] as unknown as Parameters<typeof QuickTransactionForm>[0]["accountGroups"];
const lists = { accounts: [account], payees: [], categories: [], categoryGroups: [], payeeRules: {} };

beforeAll(() => {
  // jsdom has no dialogs.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
});
beforeEach(() => {
  vi.useFakeTimers();
  server.applyChange.mockReset().mockResolvedValue({ success: true });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("typed minus signs", () => {
  const quick = () => render(<QuickTransactionForm {...lists} accountGroups={accountGroups} today="2026-12-24" symbol="¥" decimals={0} />);
  const inline = () => render(<table><tbody><InlineEntryRow data={lists as unknown as ReturnType<typeof ledgerWorkspace>} accountGroups={accountGroups}
    defaultDate="2026-12-24" showAccountColumn hasRunningBalance={false} colSpan={9} symbol="¥" decimals={0} onSavedNew={() => {}} onClose={() => {}} /></tbody></table>);

  it.each([["Expense", "-500"], ["Income", "500"]])("saves -500 as %s with the chosen direction", async (kind, amount) => {
    const { container } = quick();
    fireEvent.click(screen.getByRole("button", { name: kind }));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "-500" } });
    // Enter submits without leaving the field, so the blur clean-up never runs.
    fireEvent.submit(container.querySelector("form")!);
    await settle();
    expect(sent()).toMatchObject([{ operation: "ledger", amount }]);
  });

  it.each([["Payment", "-700"], ["Deposit", "700"]])("keeps the %s column's direction", async (column, amount) => {
    inline();
    const field = screen.getByRole("textbox", { name: column });
    fireEvent.change(field, { target: { value: "-700" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await settle();
    expect(sent()).toMatchObject([{ operation: "ledger", amount }]);
  });
});

describe("dialogs", () => {
  const open = () => {
    const onClose = vi.fn();
    render(<Modal title="Edit" onClose={onClose}><Field label="Notes"><input /></Field><Field label="Date"><DateField defaultValue="2026-12-24" /></Field></Modal>);
    return { onClose, dialog: screen.getByRole("dialog", { name: "Edit" }) };
  };
  const clickBackdrop = (dialog: HTMLElement) => { fireEvent.pointerDown(dialog); fireEvent.click(dialog); };

  it("closes on a click beside it only while nothing was entered", async () => {
    const first = open();
    clickBackdrop(first.dialog);
    await settle();
    expect(first.onClose).toHaveBeenCalledOnce();
    cleanup();

    const second = open();
    fireEvent.input(screen.getByLabelText("Notes"), { target: { value: "typed" } });
    clickBackdrop(second.dialog);
    await settle();
    expect(second.onClose).not.toHaveBeenCalled();
  });

  it("stays open when a drag that began inside ends on the backdrop", async () => {
    const { onClose, dialog } = open();
    fireEvent.pointerDown(screen.getByLabelText("Notes"));
    fireEvent.click(dialog);
    await settle();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("lets Escape close the calendar without reaching the dialog", () => {
    open();
    const button = screen.getByRole("button", { name: "Open calendar" });
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    const escape = createEvent.keyDown(button, { key: "Escape" });
    fireEvent(button, escape);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    // The browser closes a dialog on Escape unless the key press was handled.
    expect(escape.defaultPrevented).toBe(true);
  });
});

describe("saving and deleting", () => {
  it("keeps the form and its values when the server can't be reached", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    server.applyChange.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<ActionForm operation="loan"><Field label="Loan title"><input name="title" /></Field></ActionForm>);
    const title = screen.getByLabelText<HTMLInputElement>("Loan title");
    fireEvent.change(title, { target: { value: "Trip" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await settle();
    expect(screen.getByRole("alert").textContent).toMatch(/didn't respond/);
    expect(title.value).toBe("Trip");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await settle();
    expect(sent()).toMatchObject([{ title: "Trip" }, { title: "Trip" }]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("deletes only after a separate second click", async () => {
    render(<ActionForm danger operation="loan-delete" label="Delete loan">{null}</ActionForm>);
    const button = screen.getByRole("button");
    fireEvent.click(button);
    fireEvent.click(button);
    await settle();
    expect(server.applyChange).not.toHaveBeenCalled();
    expect(button.textContent).toContain("Confirm delete?");
    fireEvent.click(button);
    await settle();
    expect(sent()).toMatchObject([{ operation: "loan-delete" }]);
  });

  it("asks again after leaving the delete button", async () => {
    render(<ActionForm danger operation="loan-delete" label="Delete loan">{null}</ActionForm>);
    const button = screen.getByRole("button");
    fireEvent.click(button);
    fireEvent.blur(button);
    await settle();
    fireEvent.click(button);
    await settle();
    expect(server.applyChange).not.toHaveBeenCalled();
  });
});

describe("payee rules", () => {
  const choose = (field: string, option: string) => {
    fireEvent.click(screen.getByRole("combobox", { name: field }));
    fireEvent.mouseDown(within(screen.getByRole("listbox", { name: field })).getByRole("option", { name: option }));
  };

  it("shows the chosen payee's own rule, so saving keeps it", async () => {
    render(<PayeeRuleForm payees={[{ id: "market", name: "Market" }, { id: "cafe", name: "Cafe" }]}
      categories={[{ id: "food", name: "Food" }, { id: "fun", name: "Fun" }]} rules={[{ payeeId: "market", categoryId: "food" }]} />);
    choose("Payee", "Cafe");
    expect(screen.getByRole("combobox", { name: "Assign category" }).textContent).toBe("Choose a category");
    choose("Payee", "Market");
    expect(screen.getByRole("combobox", { name: "Assign category" }).textContent).toBe("Food");
    fireEvent.click(screen.getByRole("button", { name: "Update rule" }));
    await settle();
    expect(sent()).toMatchObject([{ operation: "payee-rule", payeeId: "market", categoryId: "food" }]);
    choose("Assign category", "Remove rule");
    expect(screen.getByRole("button", { name: /Remove rule|Saved/ })).toBeTruthy();
  });
});

describe("transactions page", () => {
  const entry = {
    id: "lunch", accountId: "bank", amount: -500, date: "2026-12-24", payeeId: null, categoryId: null, notes: "Lunch", status: "uncleared",
    parentTransactionId: null, isSplitParent: false, transferTransactionId: null,
  };
  const open = (narrow: boolean) => {
    vi.stubGlobal("matchMedia", () => ({ matches: narrow, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    render(<Ledger data={{ ...lists, entries: [entry] } as unknown as ReturnType<typeof ledgerWorkspace>} accountGroups={accountGroups}
      today="2026-12-24" symbol="¥" decimals={0} reconciledDates={{}} />);
  };
  afterEach(() => vi.unstubAllGlobals());

  it("edits in a dialog on narrow screens", () => {
    open(true);
    fireEvent.click(screen.getByRole("button", { name: /^Edit/ }));
    expect(within(screen.getByRole("dialog", { name: "Edit transaction" })).getByLabelText<HTMLInputElement>("Amount").value).toBe("500");
  });

  it("edits in the table on wide screens", () => {
    open(false);
    fireEvent.click(screen.getByRole("button", { name: /^Edit/ }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Payment" }).value).toBe("500");
  });

  it("ignores the N shortcut while a dialog is open", () => {
    open(true);
    const other = render(<Modal title="Other" onClose={() => {}}>Text</Modal>);
    fireEvent.keyDown(document.body, { key: "n" });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    other.unmount();
    fireEvent.keyDown(document.body, { key: "n" });
    expect(screen.getByRole("dialog", { name: "New transaction" })).toBeTruthy();
  });
});
