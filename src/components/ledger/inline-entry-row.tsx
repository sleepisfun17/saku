"use client";

import { startTransition, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, Lock, Split, Trash2, X } from "lucide-react";
import type { AccountPickerGroup } from "@/db/accountSidebar";
import { formatMoneyInput, tryEvaluateMoneyMagnitude } from "@/domain/money";
import { useLocale } from "@/i18n/client";
import { buildCategoryGroups, buildPayeeGroups, Combobox } from "../combobox";
import { accountSelectGroups, CustomSelect } from "../custom-select";
import { DateField } from "../date-field";
import { NotesInput } from "../notes-input";
import { ShortfallNote, useShortfall } from "../shortfall-note";
import { SimilarEntriesNote, useSimilarEntries } from "../similar-entries";
import { useApplyChange } from "../use-apply-change";
import { useConfirm } from "../use-confirm";
import { SplitEditor } from "./split-editor";
import type { EditField, Entry, LedgerData } from "./types";
import { useSplits } from "./use-splits";

export function InlineEntryRow({
  data,
  accountGroups,
  entry,
  copyOf,
  focusField,
  reminder,
  initialAccountId,
  defaultDate,
  showAccountColumn,
  hasRunningBalance,
  colSpan,
  symbol,
  decimals,
  onSavedNew,
  onDraftChange,
  onClose,
}: {
  data: LedgerData;
  accountGroups: AccountPickerGroup[];
  entry?: Entry;
  /** Starts a new transaction with the same details. */
  copyOf?: Entry;
  focusField?: EditField;
  /** Counts the attempts to leave with unsaved changes. Each one points back to this row. */
  reminder: number;
  initialAccountId?: string;
  defaultDate: string;
  showAccountColumn: boolean;
  hasRunningBalance: boolean;
  colSpan: number;
  symbol: string;
  decimals: number;
  onSavedNew: (dateUsed: string) => void;
  /** Whether closing the row now would lose something. */
  onDraftChange: (unsaved: boolean) => void;
  onClose: () => void;
}) {
  const { t } = useLocale();
  const isNew = !entry;
  const source = entry ?? copyOf;
  const children = useMemo(
    () => (source ? data.entries.filter(({ parentTransactionId }) => parentTransactionId === source.id) : []),
    [data.entries, source],
  );
  const linked = useMemo(
    () => (source?.transferTransactionId ? data.entries.find(({ id }) => id === source.transferTransactionId) : undefined),
    [data.entries, source],
  );
  const storedPayee = data.payees.find(({ id }) => id === source?.payeeId);
  const protectedSplit = Boolean(linked?.parentTransactionId || children.some(({ kind }) => kind === "transfer"));
  const isOpeningBalance = entry?.kind === "opening_balance";
  const isReconciled = entry?.status === "reconciled";

  const [state, action, pending] = useApplyChange();
  const [deleteState, deleteAction, deleting] = useApplyChange();
  const { confirming: confirmDelete, confirm, reset: cancelDelete } = useConfirm();

  const payeeInputRef = useRef<HTMLInputElement>(null);
  const rowRef = useRef<HTMLTableRowElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);

  const [date, setDate] = useState(entry?.date ?? defaultDate);
  const [accountId, setAccountId] = useState(() => {
    if (entry) return entry.accountId;
    const open = accountGroups.flatMap((g) => g.accounts).filter((a) => !a.closed);
    return open.find((a) => a.id === (copyOf?.accountId ?? initialAccountId))?.id ?? open[0]?.id ?? "";
  });

  const [transferAccountId, setTransferAccountId] = useState(linked?.accountId ?? "");
  const [payeeName, setPayeeName] = useState(storedPayee?.name ?? "");
  const [notes, setNotes] = useState(source?.notes ?? "");
  const [categoryId, setCategoryId] = useState<string>(() => {
    if (children.length > 0) return "__split__";
    if (source?.kind === "transfer") {
      const acc = data.accounts.find((a) => a.id === source.accountId);
      return (acc?.onBudget ? source.categoryId : linked?.categoryId) ?? "";
    }
    return source?.categoryId ?? "";
  });
  const [categoryTouched, setCategoryTouched] = useState(Boolean(source));
  const [payment, setPayment] = useState(() =>
    source && source.amount < 0 ? formatMoneyInput(Math.abs(source.amount), symbol, decimals) : "",
  );
  const [deposit, setDeposit] = useState(() =>
    source && source.amount > 0 ? formatMoneyInput(source.amount, symbol, decimals) : "",
  );
  const [cleared, setCleared] = useState(entry ? entry.status !== "uncleared" : false);
  const splits = useSplits({
    entry: source,
    storedLines: children,
    total: tryEvaluateMoneyMagnitude(payment.trim() || deposit, decimals, symbol),
    symbol,
    decimals,
  });

  const submittedDateRef = useRef(date);

  const draft = JSON.stringify([date, accountId, transferAccountId, payeeName, notes, categoryId, payment, deposit, cleared,
    categoryId === "__split__" ? splits.lines : null]);
  // What the row held when it opened. A copy starts out unsaved. Null takes the next draft as the new start.
  const [savedDraft, setSavedDraft] = useState<string | null>(copyOf ? "" : draft);
  if (savedDraft === null) setSavedDraft(draft);
  const unsaved = savedDraft !== null && savedDraft !== draft;
  // The draft Escape was pressed on. Another Escape closes it, and typing more asks again.
  const [escapedDraft, setEscapedDraft] = useState<string | null>(null);
  const askedToClose = unsaved && escapedDraft === draft;
  useEffect(() => {
    onDraftChange(unsaved);
    return () => onDraftChange(false);
  }, [unsaved, onDraftChange]);
  useEffect(() => {
    if (reminder) saveRef.current?.focus();
  }, [reminder]);

  const [startField] = useState(focusField);
  useEffect(() => {
    const find = (field: EditField) =>
      rowRef.current?.querySelector<HTMLElement>(`[data-field="${field}"] :is(input, textarea, .custom-select-trigger):not(:disabled)`);
    const field = (startField && find(startField)) || find("payeeName") || find("notes");
    field?.focus();
    // Ready to type a new value. A note is more often added to.
    if (field instanceof HTMLInputElement) field.select();
    else if (field instanceof HTMLTextAreaElement) field.setSelectionRange(field.value.length, field.value.length);
  }, [startField]);

  // A saved new entry clears the draft so the next one can be typed straight away.
  const [handledState, setHandledState] = useState(state);
  if (handledState !== state) {
    setHandledState(state);
    if (state.success && isNew && !deleteState.success) {
      setTransferAccountId("");
      setPayeeName("");
      setNotes("");
      setCategoryId("");
      setCategoryTouched(false);
      setPayment("");
      setDeposit("");
      setCleared(false);
      setSavedDraft(null);
    }
  }

  useEffect(() => {
    if (deleteState.success) {
      onClose();
      return;
    }
    if (state.success) {
      if (isNew) {
        onSavedNew(submittedDateRef.current);
        requestAnimationFrame(() => payeeInputRef.current?.focus());
      } else {
        onClose();
      }
    }
  }, [state, deleteState.success, isNew, onClose, onSavedNew]);

  const isTransfer = Boolean(transferAccountId);
  const currentAccount = data.accounts.find((a) => a.id === accountId);
  const targetAccount = data.accounts.find((a) => a.id === transferAccountId);
  const transferNeedsCategory =
    isTransfer && currentAccount && targetAccount && currentAccount.onBudget !== targetAccount.onBudget;

  const payeeGroups = useMemo(
    () =>
      buildPayeeGroups({
        accounts: data.accounts,
        payees: data.payees,
        currentAccountId: accountId,
        linkedAccountId: linked?.accountId,
        includeTransfers: !isOpeningBalance && (!entry || entry.kind !== "transfer" || Boolean(transferAccountId)),
        labels: {
          transfers: t.ledger.transfersGroup,
          payees: t.ledger.payeesGroup,
          transferPrefix: t.ledger.transferPrefix,
        },
      }),
    [data.accounts, data.payees, accountId, linked?.accountId, isOpeningBalance, entry, transferAccountId, t],
  );

  const categoryOptions = useMemo(
    () =>
      buildCategoryGroups({
        categories: data.categories,
        categoryGroups: data.categoryGroups,
        selectedCategoryId: categoryId === "__split__" ? null : categoryId,
        allowSplit: !isTransfer && !isOpeningBalance,
        labels: {
          options: t.ledger.optionsGroup,
          split: t.ledger.splitTransaction,
          uncategorized: t.common.uncategorized,
        },
      }),
    [data.categories, data.categoryGroups, categoryId, isTransfer, isOpeningBalance, t],
  );

  const payeeValue = transferAccountId ? `transfer:${transferAccountId}` : payeeName ? `payee:${payeeName}` : "";
  const payeeDisplay = transferAccountId
    ? `${t.ledger.transferPrefix} · ${targetAccount?.name ?? ""}`
    : payeeName;

  const categoryDisplay =
    isTransfer && !transferNeedsCategory
      ? t.ledger.transferPrefix
      : categoryId === "__split__"
        ? t.ledger.splitTransaction
        : data.categories.find((c) => c.id === categoryId)?.name ?? "";

  const isSplit = categoryId === "__split__" && !isTransfer;
  // A copy repeats something on purpose.
  const magnitude = isNew && !copyOf && !isTransfer ? tryEvaluateMoneyMagnitude(payment.trim() || deposit, decimals, symbol) : null;
  const similar = useSimilarEntries({ accountId, date, amount: magnitude && (payment.trim() ? -magnitude : magnitude) });
  const paid = isTransfer || isOpeningBalance ? null : tryEvaluateMoneyMagnitude(payment, decimals, symbol);
  const shortfall = useShortfall({ accounts: data.accounts, accountId, date, entry, amount: paid && -paid });
  const canSplit = !isTransfer && !isOpeningBalance && !protectedSplit;
  const chooseCategory = (next: string) => {
    if (next === "__split__") splits.start(categoryId);
    setCategoryTouched(true);
    setCategoryId(next);
  };

  const handlePayeeSelect = (val: string, label: string) => {
    if (val.startsWith("transfer:")) {
      const targetId = val.slice("transfer:".length);
      setTransferAccountId(targetId);
      setPayeeName("");
      if (categoryId === "__split__") setCategoryId("");
      return;
    }
    const name = val.startsWith("payee:") ? val.slice("payee:".length) : label;
    setTransferAccountId("");
    setPayeeName(name);
    if (!categoryTouched && name) {
      const matched = data.payees.find((p) => !p.transferAccountId && p.name.toLowerCase() === name.toLowerCase());
      if (matched && data.payeeRules[matched.id]) {
        setCategoryId(data.payeeRules[matched.id]!);
      }
    }
  };

  const submitRow = () => {
    if (pending || deleting) return;
    submittedDateRef.current = date;
    const formData = new FormData();
    formData.set("operation", "ledger");
    if (entry) formData.set("id", entry.id);
    formData.set("accountId", accountId);
    formData.set("date", date);
    formData.set("notes", notes);
    formData.set("status", isReconciled ? "reconciled" : cleared ? "cleared" : "uncleared");

    if (protectedSplit && entry) {
      formData.set("amount", formatMoneyInput(entry.amount, symbol, decimals));
    } else if (payment.trim()) {
      const val = tryEvaluateMoneyMagnitude(payment, decimals, symbol);
      formData.set("amount", val !== null ? formatMoneyInput(-val, symbol, decimals) : `-(${payment})`);
    } else if (deposit.trim()) {
      const val = tryEvaluateMoneyMagnitude(deposit, decimals, symbol);
      formData.set("amount", val !== null ? formatMoneyInput(val, symbol, decimals) : deposit);
    } else {
      formData.set("amount", "");
    }

    if (isTransfer) {
      formData.set("transferAccountId", transferAccountId);
      formData.set("categoryId", transferNeedsCategory ? categoryId : "");
    } else {
      formData.set("payeeName", payeeName);
      if (categoryId === "__split__") {
        if (!protectedSplit && !splits.appendTo(formData, payment.trim() ? -1 : 1)) return;
      } else {
        formData.set("categoryId", categoryId);
      }
    }

    startTransition(() => action(formData));
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    // Enter also confirms text from a Japanese keyboard.
    if (event.nativeEvent.isComposing) return;
    // Enter on a button presses that button.
    if (event.key === "Enter" && (event.target as HTMLElement).closest("button")) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (event.repeat) return;
      if (unsaved && !askedToClose) setEscapedDraft(draft);
      else onClose();
      return;
    }
    if (event.key === "Enter" && !event.defaultPrevented) {
      event.preventDefault();
      submitRow();
    }
  };

  const handleDelete = () => {
    if (!entry || pending || deleting) return;
    if (!confirm()) return;
    const formData = new FormData();
    formData.set("operation", "ledger-delete");
    formData.set("id", entry.id);
    startTransition(() => deleteAction(formData));
  };

  const error = (isSplit ? splits.error : null) ?? state.error ?? deleteState.error;

  return (
    <>
      <tr ref={rowRef} className="inline-entry-row" data-unsaved={unsaved || undefined} onKeyDown={handleKeyDown}>
        <td data-field="date">
          <DateField
            ariaLabel={t.common.date}
            value={date}
            disabled={protectedSplit}
            onChange={setDate}
          />
        </td>
        <td data-field="payeeName">
          <Combobox
            inputRef={payeeInputRef}
            compact
            value={payeeValue}
            displayValue={payeeDisplay}
            groups={payeeGroups}
            allowCreate={!isTransfer}
            disabled={protectedSplit || isOpeningBalance}
            placeholder={t.ledger.payeeOrTransfer}
            ariaLabel={t.common.payee}
            onSelect={handlePayeeSelect}
          />
        </td>
        <td data-field="notes">
          <NotesInput inTable ariaLabel={t.common.notes} placeholder={t.common.notes} value={notes} onChange={setNotes} />
        </td>
        {showAccountColumn && (
          <td data-field="accountName">
            <CustomSelect
              compact
              ariaLabel={t.common.account}
              value={accountId}
              disabled={protectedSplit}
              groups={accountSelectGroups(accountGroups, ({ id, closed }) => !closed || entry?.accountId === id)}
              onChange={(nextAccountId) => {
                setAccountId(nextAccountId);
                if (nextAccountId === transferAccountId) setTransferAccountId("");
              }}
            />
          </td>
        )}
        <td data-field="categoryName">
          {isSplit && !protectedSplit ? (
            <span className="muted">{t.ledger.splitBelow}</span>
          ) : (
            <div className="category-split">
              <Combobox
                compact
                value={categoryId}
                displayValue={categoryDisplay}
                groups={categoryOptions}
                disabled={protectedSplit || isOpeningBalance || (isTransfer && !transferNeedsCategory)}
                placeholder={isTransfer && !transferNeedsCategory ? t.ledger.transferPrefix : t.common.category}
                ariaLabel={t.common.category}
                onSelect={chooseCategory}
              />
              {canSplit && (
                <button type="button" className="button secondary split-start" title={t.ledger.splitHint} onClick={() => chooseCategory("__split__")}>
                  <Split size={13} /> {t.ledger.splitAction}
                </button>
              )}
            </div>
          )}
        </td>
        <td className="ledger-payment" data-field="payment">
          <input
            type="text"
            inputMode="decimal"
            aria-label={t.ledger.payment}
            placeholder="0"
            disabled={protectedSplit}
            value={payment}
            onChange={(event) => {
              setPayment(event.target.value);
              if (event.target.value) setDeposit("");
            }}
            onBlur={() => {
              const val = tryEvaluateMoneyMagnitude(payment, decimals, symbol);
              if (val !== null) setPayment(formatMoneyInput(val, symbol, decimals));
            }}
          />
        </td>
        <td className="ledger-deposit" data-field="deposit">
          <input
            type="text"
            inputMode="decimal"
            aria-label={t.ledger.deposit}
            placeholder="0"
            disabled={protectedSplit}
            value={deposit}
            onChange={(event) => {
              setDeposit(event.target.value);
              if (event.target.value) setPayment("");
            }}
            onBlur={() => {
              const val = tryEvaluateMoneyMagnitude(deposit, decimals, symbol);
              if (val !== null) setDeposit(formatMoneyInput(val, symbol, decimals));
            }}
          />
        </td>
        {hasRunningBalance && <td className="muted">—</td>}
        {/* Shares the narrow edit column, and wraps when both don't fit side by side. */}
        <td colSpan={2}><div className="inline-entry-end">
          {isReconciled ? (
            <span className="pill status reconciled">
              <Lock size={12} /> {t.ledger.reconciled}
            </span>
          ) : (
            <button
              type="button"
              className={`pill status cleared-toggle ${cleared ? "cleared" : "uncleared"}`}
              aria-pressed={cleared}
              onClick={() => setCleared((prev) => !prev)}
            >
              {cleared && <Check size={13} />}
              {cleared ? t.ledger.cleared : t.ledger.uncleared}
            </button>
          )}
          <div className="inline-entry-actions">
            {!confirmDelete && <button ref={saveRef} type="button" className="button primary inline-save" disabled={pending || deleting} onClick={submitRow}>
              {pending ? "…" : isNew ? t.ledger.add : t.common.save}
            </button>}
            {entry && !isReconciled && entry.kind !== "utang" && !protectedSplit && (
              <button
                type="button"
                className={confirmDelete ? "button danger inline-save" : "icon-button danger-text"}
                aria-label={confirmDelete ? undefined : t.common.delete}
                title={confirmDelete ? undefined : t.common.delete}
                disabled={pending || deleting}
                onClick={handleDelete}
                onBlur={cancelDelete}
              >
                {confirmDelete ? t.common.confirmDelete : <Trash2 size={16} />}
              </button>
            )}
            <button type="button" className="icon-button" aria-label={t.common.cancel} onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div></td>
      </tr>

      {isSplit && !protectedSplit && (
        <tr className="inline-split-row" onKeyDown={handleKeyDown}>
          <td colSpan={colSpan}>
            <SplitEditor
              splits={splits}
              categories={data.categories}
              categoryGroups={data.categoryGroups}
              symbol={symbol}
              decimals={decimals}
              onCancel={() => setCategoryId(splits.lines[0]!.categoryId)}
            />
          </td>
        </tr>
      )}

      {shortfall && (
        <tr className="inline-entry-error">
          <td colSpan={colSpan}>
            <ShortfallNote shortfall={shortfall} symbol={symbol} decimals={decimals} />
          </td>
        </tr>
      )}

      {similar.length > 0 && (
        <tr className="inline-entry-error">
          <td colSpan={colSpan}>
            <SimilarEntriesNote entries={similar} />
          </td>
        </tr>
      )}

      {(askedToClose || (reminder > 0 && unsaved && !error)) && (
        <tr className="inline-entry-error">
          <td colSpan={colSpan}>
            <p role="status">{askedToClose ? t.common.escapeAgain : t.ledger.finishDraft}</p>
          </td>
        </tr>
      )}

      {error && (
        <tr className="inline-entry-error">
          <td colSpan={colSpan}>
            <p className="form-error" role="alert">
              {error}
            </p>
          </td>
        </tr>
      )}
    </>
  );
}
