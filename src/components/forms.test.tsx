// @vitest-environment jsdom
import { act, cleanup, createEvent, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FormState } from "@/app/actions";
import type { LedgerPage } from "@/db/ledgerPage";
import { defaultLedgerQuery, type LedgerQuery } from "@/domain/ledgerQuery";

const server = vi.hoisted(() => ({ applyChange: vi.fn<(state: FormState, form: FormData) => Promise<FormState>>() }));
vi.mock("@/app/actions", () => ({ applyChange: server.applyChange }));
const router = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { AddSaving, AllocationCell } from "./budget-controls";
import { DateField } from "./date-field";
import { ActionForm, Field, Modal } from "./forms";
import { InlineEntryRow } from "./ledger/inline-entry-row";
import { Ledger } from "./ledger/ledger";
import { QuickTransactionForm } from "./quick-transaction-form";
import { PayeeRuleForm } from "./settings-controls";

const sent = () => server.applyChange.mock.calls.map(([, form]) => Object.fromEntries(form));
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(1000); });
const account = { id: "bank", name: "Bank", type: "checking", onBudget: true, closed: false } as LedgerPage["accounts"][number];
const accountGroups = [{ label: "", accounts: [account] }] as unknown as Parameters<typeof QuickTransactionForm>[0]["accountGroups"];
const lists = { accounts: [account], payees: [], categories: [], categoryGroups: [], payeeRules: {} };

beforeAll(() => {
  // jsdom has no dialogs.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
});
beforeEach(() => {
  vi.useFakeTimers();
  router.replace.mockReset();
  server.applyChange.mockReset().mockResolvedValue({ success: true });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("typed minus signs", () => {
  const quick = () => render(<QuickTransactionForm {...lists} accountGroups={accountGroups} today="2026-12-24" symbol="¥" decimals={0} />);
  const inline = () => render(<table><tbody><InlineEntryRow data={lists as unknown as LedgerPage} accountGroups={accountGroups}
    defaultDate="2026-12-24" showAccountColumn hasRunningBalance={false} colSpan={9} symbol="¥" decimals={0} onSavedNew={() => {}} onDraftChange={() => {}} reminder={0} onClose={() => {}} /></tbody></table>);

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

  it("asks before Escape throws away what was typed", async () => {
    const { onClose, dialog } = open();
    const escape = () => fireEvent(dialog, new Event("cancel", { cancelable: true }));
    const notes = screen.getByLabelText("Notes");
    fireEvent.input(notes, { target: { value: "typed" } });
    escape();
    await settle();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("Unsaved changes");
    // Typing on takes the question back.
    fireEvent.input(notes, { target: { value: "typed more" } });
    expect(screen.queryByRole("alert")).toBeNull();
    escape();
    escape();
    await settle();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("closes on the first Escape while nothing was entered", async () => {
    const { onClose, dialog } = open();
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    await settle();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("asks before Escape throws away a half-typed row", () => {
    const onClose = vi.fn();
    render(<table><tbody><InlineEntryRow data={lists as unknown as LedgerPage} accountGroups={accountGroups}
      defaultDate="2026-12-24" showAccountColumn hasRunningBalance={false} colSpan={9} symbol="¥" decimals={0} onSavedNew={() => {}} onDraftChange={() => {}} reminder={0} onClose={onClose} /></tbody></table>);
    const field = screen.getByRole("textbox", { name: "Payment" });
    fireEvent.change(field, { target: { value: "700" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText(/Unsaved changes/)).toBeTruthy();
    fireEvent.keyDown(field, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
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

describe("splitting a transaction", () => {
  const data = {
    ...lists, categoryGroups: [{ id: "daily", name: "Daily", hidden: false }],
    categories: [["food", "Food"], ["care", "Care"]].map(([id, name]) => ({ id, name, groupId: "daily", hidden: false })),
  } as unknown as LedgerPage;
  const receipt = { id: "aeon", accountId: "bank", amount: -1753, date: "2026-12-23", payeeId: null, categoryId: "food", notes: "Aeon", status: "uncleared",
    kind: "regular", parentTransactionId: null, isSplitParent: false, transferTransactionId: null } as unknown as (typeof data)["entries"][number];
  const refunded = [{ ...receipt, id: "a", amount: 247, categoryId: "care", notes: "coupon", parentTransactionId: "aeon" },
    { ...receipt, id: "b", amount: -2000, notes: "", parentTransactionId: "aeon" }];
  const views = {
    table: (entry = receipt, children: typeof refunded = []) => render(<table><tbody><InlineEntryRow data={{ ...data, entries: [entry, ...children] }} accountGroups={accountGroups} entry={entry}
      defaultDate="2026-12-24" showAccountColumn hasRunningBalance={false} colSpan={9} symbol="¥" decimals={0} onSavedNew={() => {}} onDraftChange={() => {}} reminder={0} onClose={() => {}} /></tbody></table>),
    dialog: (entry = receipt, children: typeof refunded = []) => render(<QuickTransactionForm {...data} accountGroups={accountGroups} today="2026-12-24" symbol="¥" decimals={0}
      entry={entry} childrenEntries={children} />),
  };
  const box = (name: string) => screen.getByRole<HTMLInputElement>("textbox", { name });
  const type = (name: string, value: string) => fireEvent.change(box(name), { target: { value } });
  const pick = (name: string, option: string) => {
    fireEvent.focus(screen.getByRole("combobox", { name }));
    fireEvent.mouseDown(screen.getByRole("option", { name: option }));
    fireEvent.blur(screen.getByRole("combobox", { name }));
  };
  const save = async () => { fireEvent.click(screen.getByRole("button", { name: "Save" })); await settle(); };
  const sentSplits = () => server.applyChange.mock.calls.map(([, form]) => form.getAll("splitCategory").map((id, i) => [id, form.getAll("splitAmount")[i]]));

  it("shows the rest with the currency's own thousands mark", () => {
    render(<QuickTransactionForm {...data} accountGroups={accountGroups} today="2026-12-24" symbol="Rp" decimals={0} entry={{ ...receipt, amount: -186_500 }} childrenEntries={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Split" }));
    type("Split 2 Amount", "142.000");
    expect(box("Split 1 Amount").placeholder).toBe("44.500");
  });

  describe.each(["table", "dialog"] as const)("in the %s", (view) => {
    it("keeps the category for the rest and saves both parts", async () => {
      views[view]();
      fireEvent.click(screen.getByRole("button", { name: "Split" }));
      expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Split 2 Category" }));
      pick("Split 2 Category", "Care");
      type("Split 2 Amount", "300");
      expect(box("Split 1 Amount").placeholder).toBe("1,453");
      await save();
      expect(sentSplits()).toEqual([[["food", "-1453"], ["care", "-300"]]]);
      expect(sent()).toMatchObject([{ amount: "-1753" }]);
    });

    it("explains why it can't save when the parts go over the total", async () => {
      views[view]();
      fireEvent.click(screen.getByRole("button", { name: "Split" }));
      type("Split 2 Amount", "2000");
      await save();
      expect(server.applyChange).not.toHaveBeenCalled();
      expect(screen.getByRole("alert").textContent).toBe("¥247 over the total");
    });

    it("opens a stored split largest first and keeps its refund line", async () => {
      views[view]({ ...receipt, categoryId: null, isSplitParent: true }, refunded);
      expect([box("Split 1 Amount").value, box("Split 2 Amount").value]).toEqual(["2000", "-247"]);
      await save();
      expect(sentSplits()).toEqual([[["food", "-2000"], ["care", "247"]]]);
    });

    it("goes back to the original category when cancelled", async () => {
      views[view]();
      fireEvent.click(screen.getByRole("button", { name: "Split" }));
      fireEvent.click(screen.getByRole("button", { name: "Cancel split" }));
      await save();
      expect(sent()).toMatchObject([{ categoryId: "food" }]);
      expect(sentSplits()).toEqual([[]]);
    });

    it("never picks Split with Enter, but finds it by name", () => {
      views[view]();
      const category = screen.getByRole("combobox", { name: "Category" });
      fireEvent.focus(category);
      expect(screen.queryByRole("option", { name: "Split transaction" })).toBeNull();
      fireEvent.keyDown(category, { key: "Enter" });
      expect((category as HTMLInputElement).value).toBe("Food");
      fireEvent.change(category, { target: { value: "split" } });
      fireEvent.keyDown(category, { key: "Enter" });
      expect(box("Split 2 Amount")).toBeTruthy();
    });
  });

  it("saves with Enter from a split line, and leaves Enter on a button to that button", async () => {
    views.table();
    fireEvent.click(screen.getByRole("button", { name: "Split" }));
    type("Split 2 Amount", "300");
    fireEvent.keyDown(screen.getByRole("button", { name: "Cancel split" }), { key: "Enter" });
    await settle();
    expect(server.applyChange).not.toHaveBeenCalled();
    fireEvent.keyDown(box("Split 2 Amount"), { key: "Enter" });
    await settle();
    expect(sentSplits()).toEqual([[["food", "-1453"], ["", "-300"]]]);
  });

  it("names the largest part in the list", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    render(<Ledger data={{ ...data, entries: [{ ...receipt, categoryId: null, isSplitParent: true }, ...refunded], rowIds: [receipt.id], total: 1, page: 1, running: null }} query={defaultLedgerQuery} accountGroups={accountGroups}
      today="2026-12-24" symbol="¥" decimals={0} reconciledDates={{}} />);
    expect(screen.getByRole("button", { name: /Food\s*\+ 1 more/ }).title).toBe("Split: Food, Care");
    vi.unstubAllGlobals();
  });
});

describe("transactions page", () => {
  const entry = {
    id: "lunch", accountId: "bank", amount: -500, date: "2026-12-24", payeeId: null, categoryId: null, notes: "Lunch", status: "uncleared",
    parentTransactionId: null, isSplitParent: false, transferTransactionId: null,
  };
  const view = (query: Partial<LedgerQuery> = {}, data: Partial<LedgerPage> = {}) =>
    <Ledger data={{ ...lists, entries: [entry], rowIds: [entry.id], total: 1, page: 1, running: null, ...data } as unknown as LedgerPage}
      query={{ ...defaultLedgerQuery, ...query }} accountGroups={accountGroups} today="2026-12-24" symbol="¥" decimals={0} reconciledDates={{}} />;
  const open = (narrow: boolean, query?: Partial<LedgerQuery>, data?: Partial<LedgerPage>) => {
    vi.stubGlobal("matchMedia", () => ({ matches: narrow, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    return render(view(query, data));
  };
  const search = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Search transactions" });
  const visited = () => router.replace.mock.calls.map(([href]) => href);
  afterEach(() => vi.unstubAllGlobals());

  it("shows a cleared mark at once, keeps the same button, and sends the change", async () => {
    let finish!: (state: FormState) => void;
    server.applyChange.mockReturnValue(new Promise((done) => { finish = done; }));
    open(false);
    const button = screen.getByRole("button", { name: "Uncleared" });
    fireEvent.click(button);
    await settle();
    expect(button.isConnected).toBe(true);
    expect(button.textContent).toBe("Cleared");
    expect(sent()).toEqual([{ operation: "ledger-toggle-status", id: "lunch" }]);
    await act(async () => finish({ success: true }));
  });

  it("puts the old mark back and says why when the change is refused", async () => {
    server.applyChange.mockResolvedValue({ error: "This transaction is reconciled." });
    open(false);
    const button = screen.getByRole("button", { name: "Uncleared" });
    fireEvent.click(button);
    await settle();
    expect(button.textContent).toBe("Uncleared");
    expect(screen.getByRole("alert").textContent).toBe("This transaction is reconciled.");
  });

  it("keeps a row's buttons in place when it opens another row", async () => {
    open(false);
    const status = screen.getByRole("button", { name: "Uncleared" });
    fireEvent.keyDown(window, { key: "n" });
    await settle();
    expect(status.isConnected).toBe(true);
  });

  it("searches once typing pauses, from the first page, and keeps the other filters", async () => {
    const { rerender } = open(false, { status: "cleared", page: 2 });
    router.replace.mockImplementation(() => rerender(view({ search: "lunch", status: "cleared" })));
    for (const value of ["l", "lu", "lunch "]) fireEvent.change(search(), { target: { value } });
    expect(router.replace).not.toHaveBeenCalled();
    await settle();
    expect(visited()).toEqual(["/ledger?q=lunch&status=cleared"]);
    expect(search().value).toBe("lunch ");
  });

  it("searches at once when leaving the box, so a clicked link comes last", async () => {
    open(false);
    fireEvent.change(search(), { target: { value: "z" } });
    fireEvent.blur(search());
    expect(visited()).toEqual(["/ledger?q=z"]);
    await settle();
    expect(router.replace).toHaveBeenCalledTimes(1);
  });

  it("follows a link that changes the search, but not while typing", async () => {
    const { rerender } = open(false, { search: "lunch" });
    fireEvent.change(search(), { target: { value: "lunch b" } });
    rerender(view({ search: "lunch", page: 2 }));
    expect(search().value).toBe("lunch b");
    await settle();
    rerender(view({ search: "" }));
    expect(search().value).toBe("");
  });

  it("sorts, turns pages, and clears filters but keeps the account", async () => {
    open(false, { account: "bank", search: "lunch", sort: "payment", page: 2 }, { accounts: [{ ...account, balance: 1500 }], total: 80, page: 2, running: { byTransaction: { lunch: 1500 }, todayBalance: 1500 } });
    expect(screen.getByText("36–36 of 80")).toBeTruthy();
    expect(screen.getByText("¥1,500", { selector: "td .number" })).toBeTruthy();
    for (const name of ["Payment", "Payee", "Next", "Clear filters"]) {
      fireEvent.click(screen.getByRole("button", { name }));
      await settle();
    }
    expect(visited()).toEqual(["/ledger?account=bank&q=lunch&sort=payment&order=asc", "/ledger?account=bank&q=lunch&sort=payeeName&order=asc",
      "/ledger?account=bank&q=lunch&sort=payment&page=3", "/ledger?account=bank&sort=payment"]);
  });

  it("closes a draft when the account changes, so it isn't saved to the wrong one", () => {
    const { rerender } = open(false);
    fireEvent.keyDown(window, { key: "n" });
    expect(screen.getByRole("textbox", { name: "Payment" })).toBeTruthy();
    rerender(view({ account: "bank" }));
    expect(screen.queryByRole("textbox", { name: "Payment" })).toBeNull();
  });

  it("loads the account's entries when reconciling, or says that it couldn't", async () => {
    const reply = vi.fn().mockResolvedValueOnce(Response.json({ entries: [
      { id: "reconciled:2026-12-01", date: "2026-12-01", amount: 5000, status: "reconciled", label: "", parentTransactionId: null },
      { id: "lunch", date: "2026-12-24", amount: -500, status: "cleared", label: "Lunch", parentTransactionId: null },
    ] })).mockResolvedValueOnce(new Response(null, { status: 500 }));
    vi.stubGlobal("fetch", reply);
    vi.spyOn(console, "error").mockImplementation(() => {});
    open(false, { account: "bank" });
    fireEvent.click(screen.getByRole("button", { name: "Reconcile" }));
    await settle();
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getAllByRole("checkbox")).toHaveLength(1);
    fireEvent.change(dialog.getByLabelText("Statement balance"), { target: { value: "4500" } });
    expect(dialog.getByRole<HTMLButtonElement>("button", { name: /Finish/ }).disabled).toBe(false);
    fireEvent.click(dialog.getByRole("button", { name: "Close dialog" }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Reconcile" }));
    await settle();
    expect(screen.getByRole("alert").textContent).toMatch(/didn't load/);
  });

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

  const other = { ...entry, id: "bus", notes: "Bus", amount: -220 };
  const two = { entries: [entry, other], rowIds: ["lunch", "bus"], total: 2 } as unknown as Partial<LedgerPage>;
  const cell = (text: string) => screen.getByText(text, { selector: "td *" });
  const field = (name: string) => screen.getByRole<HTMLInputElement>("textbox", { name });

  it("opens the clicked part of a transaction, ready to type over", () => {
    open(false, {}, two);
    fireEvent.click(cell("¥220"));
    expect(document.activeElement).toBe(field("Payment"));
    expect([field("Payment").value, field("Payment").selectionStart, field("Payment").selectionEnd]).toEqual(["220", 0, 3]);
    // Nothing was typed, so another row can take over.
    fireEvent.click(cell("Lunch"));
    expect(document.activeElement).toBe(field("Notes"));
    expect(field("Notes").value).toBe("Lunch");
  });

  it("keeps what was typed when another row is clicked, until it is cancelled", () => {
    open(false, {}, two);
    fireEvent.click(cell("¥220"));
    fireEvent.change(field("Payment"), { target: { value: "230" } });
    fireEvent.click(cell("Lunch"));
    expect(field("Payment").value).toBe("230");
    expect(screen.getByRole("status").textContent).toBe("Save or cancel this transaction first.");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Save" }));
    fireEvent.keyDown(field("Payment"), { key: "Escape" });
    fireEvent.keyDown(field("Payment"), { key: "Escape" });
    fireEvent.click(cell("Lunch"));
    expect(field("Notes").value).toBe("Lunch");
  });

  it("leaves loans, status marks and selected text alone", () => {
    open(false, {}, { entries: [{ ...entry, kind: "utang" }, other], rowIds: ["lunch", "bus"], total: 2 } as unknown as Partial<LedgerPage>);
    fireEvent.click(cell("Lunch"));
    fireEvent.click(screen.getByRole("button", { name: "Uncleared" }));
    vi.spyOn(window, "getSelection").mockReturnValue({ toString: () => "Bus" } as Selection);
    fireEvent.click(cell("Bus"));
    expect(screen.queryByRole("textbox", { name: "Payment" })).toBeNull();
  });

  it("saves the dialog with Enter in the notes, but not while Japanese text is being confirmed", async () => {
    open(true);
    fireEvent.click(cell("Lunch"));
    const notes = screen.getByLabelText("Notes");
    fireEvent.change(notes, { target: { value: "Lunch\nwith Aki" } });
    fireEvent.keyDown(notes, { key: "Enter", isComposing: true });
    await settle();
    expect(sent()).toEqual([]);
    fireEvent.keyDown(notes, { key: "Enter" });
    await settle();
    expect(sent()).toMatchObject([{ operation: "ledger", id: "lunch", notes: "Lunch with Aki" }]);
  });

  it("opens the dialog from anywhere on the card on narrow screens", () => {
    open(true);
    fireEvent.click(cell("Lunch"));
    expect(screen.getByRole("dialog", { name: "Edit transaction" })).toBeTruthy();
  });

  describe("right-click menu", () => {
    const rightClick = (text: string, init = {}) => fireEvent.contextMenu(cell(text), { clientX: 40, clientY: 40, ...init });
    const item = (name: string | RegExp) => screen.getByRole("menuitem", { name });

    it("deletes after a second click, and not with a double-click", async () => {
      open(false, {}, two);
      // False means the browser's own menu stays away.
      expect(rightClick("Bus")).toBe(false);
      fireEvent.click(item("Delete"));
      fireEvent.click(item("Confirm delete?"));
      await act(async () => { await vi.advanceTimersByTimeAsync(600); });
      expect(sent()).toEqual([]);
      fireEvent.click(item("Confirm delete?"));
      await settle();
      expect(sent()).toEqual([{ operation: "ledger-delete", id: "bus" }]);
      expect(screen.queryByRole("menu")).toBeNull();
    });

    it("changes the status, and shows why it was refused", async () => {
      server.applyChange.mockResolvedValue({ error: "Refused." });
      open(false, {}, two);
      rightClick("Bus");
      fireEvent.click(item("Mark as cleared"));
      await settle();
      expect(sent()).toEqual([{ operation: "ledger-toggle-status", id: "bus" }]);
      expect(screen.getByRole("alert").textContent).toBe("Refused.");
    });

    it("duplicates into a new uncleared transaction for today", async () => {
      open(false, {}, { ...two, entries: [entry, { ...other, date: "2026-11-02", status: "cleared" }] as unknown as LedgerPage["entries"] });
      rightClick("Bus");
      fireEvent.click(item("Duplicate"));
      expect(document.activeElement).toBe(field("Payment"));
      // The copy isn't saved yet, so another row can't replace it.
      fireEvent.click(cell("Lunch"));
      expect(field("Notes").value).toBe("Bus");
      fireEvent.click(screen.getByRole("button", { name: "Add" }));
      await settle();
      expect(sent()).toMatchObject([{ operation: "ledger", accountId: "bank", amount: "-220", date: "2026-12-24", notes: "Bus", status: "uncleared" }]);
      expect(sent()[0]).not.toHaveProperty("id");
      expect(screen.queryByRole("textbox", { name: "Payment" })).toBeNull();
    });

    it("explains why a reconciled transaction can't be deleted", async () => {
      open(false, {}, { entries: [{ ...entry, status: "reconciled" }] as unknown as LedgerPage["entries"] });
      rightClick("Lunch");
      const remove = item(/^Delete/);
      expect(remove.textContent).toBe("DeleteReconciled, so it's locked");
      fireEvent.click(remove);
      await settle();
      fireEvent.click(remove);
      await settle();
      expect(sent()).toEqual([]);
    });

    it("filters by payee, and offers only Loans for a loan", () => {
      const payees = [{ id: "shop", name: "Cook Mart ", transferAccountId: null }] as unknown as LedgerPage["payees"];
      open(false, {}, { payees, entries: [{ ...entry, payeeId: "shop" }, { ...other, kind: "utang" }] as unknown as LedgerPage["entries"], rowIds: ["lunch", "bus"] });
      rightClick("Bus");
      expect(screen.getAllByRole("menuitem").map(({ textContent }) => textContent)).toEqual(["Open Loans"]);
      fireEvent.pointerDown(document.body);
      rightClick("Lunch");
      fireEvent.click(item(/^Show only Cook Mart/));
      expect(visited()).toEqual(["/ledger?payee=cook+mart"]);
    });

    it("works with the keyboard and gives focus back", () => {
      open(false);
      const edit = screen.getByRole("button", { name: /^Edit/ });
      edit.focus();
      fireEvent.contextMenu(edit);
      const menu = screen.getByRole("menu");
      fireEvent.keyDown(menu, { key: "ArrowDown" });
      expect(document.activeElement).toBe(item("Edit"));
      fireEvent.keyDown(document.activeElement!, { key: "End" });
      expect(document.activeElement).toBe(item("Delete"));
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
      expect(document.activeElement).toBe(edit);
    });

    it("leaves the browser's menu for Shift, touch, text fields and selected text", () => {
      open(false, {}, two);
      expect(rightClick("Bus", { shiftKey: true })).toBe(true);
      fireEvent.click(cell("Lunch"));
      expect(fireEvent.contextMenu(field("Notes"))).toBe(true);
      const selection = vi.spyOn(window, "getSelection").mockReturnValue({ toString: () => "Bus" } as Selection);
      fireEvent.pointerDown(cell("Bus"));
      expect(rightClick("Bus")).toBe(true);
      // The press itself selecting a word doesn't count.
      selection.mockReturnValue({ toString: () => "" } as Selection);
      fireEvent.pointerDown(cell("Bus"));
      selection.mockReturnValue({ toString: () => "Bus" } as Selection);
      expect(rightClick("Bus")).toBe(false);
    });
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

describe("editing an allocation", () => {
  it("keeps the amount in place under the input, so the table doesn't move", async () => {
    render(<AllocationCell cycleId={1} categoryId="food" name="Food" amount={5000} symbol="¥" decimals={0} />);
    const amount = screen.getByRole("button", { name: "Edit Food allocation ¥5,000" });
    fireEvent.click(amount);
    expect(amount.isConnected).toBe(true);
    expect(amount.hasAttribute("data-editing")).toBe(true);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "6000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save allocation" }));
    await settle();
    await settle(); // The form stays a moment longer to show that it saved.
    expect(sent()).toMatchObject([{ operation: "allocate", categoryId: "food", amount: "6000" }]);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(amount.hasAttribute("data-editing")).toBe(false);
  });
});

it("adds what a bill still needs on top of what is already budgeted", async () => {
  render(<AddSaving cycleId={1} categoryId="gas" name="Gas" budgeted={600050} amount={25025} symbol="$" decimals={2} />);
  fireEvent.click(screen.getByRole("button", { name: "Add $250.25 to Gas" }));
  await settle();
  expect(sent()).toEqual([{ operation: "allocate", cycleId: "1", categoryId: "gas", amount: "6250.75" }]);
});
