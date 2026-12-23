"use client";

import { startTransition, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, Lock, Trash2, X } from "lucide-react";
import type { AccountPickerGroup } from "@/db/accountSidebar";
import { formatMoneyInput, sumMoney, tryEvaluateMoneyMagnitude } from "@/domain/money";
import { useLocale } from "@/i18n/client";
import { buildCategoryGroups, buildPayeeGroups, Combobox } from "../combobox";
import { accountSelectGroups, CustomSelect } from "../custom-select";
import { DateField } from "../date-field";
import { useApplyChange } from "../use-apply-change";
import { useConfirm } from "../use-confirm";
import { SplitEditor } from "./split-editor";
import type { Entry, LedgerData, SplitDraft } from "./types";

export function InlineEntryRow({
  data,
  accountGroups,
  entry,
  initialAccountId,
  defaultDate,
  showAccountColumn,
  hasRunningBalance,
  colSpan,
  symbol,
  decimals,
  onSavedNew,
  onClose,
}: {
  data: LedgerData;
  accountGroups: AccountPickerGroup[];
  entry?: Entry;
  initialAccountId?: string;
  defaultDate: string;
  showAccountColumn: boolean;
  hasRunningBalance: boolean;
  colSpan: number;
  symbol: string;
  decimals: number;
  onSavedNew: (dateUsed: string) => void;
  onClose: () => void;
}) {
  const { t } = useLocale();
  const isNew = !entry;
  const children = useMemo(
    () => (entry ? data.entries.filter(({ parentTransactionId }) => parentTransactionId === entry.id) : []),
    [data.entries, entry],
  );
  const linked = useMemo(
    () => (entry?.transferTransactionId ? data.entries.find(({ id }) => id === entry.transferTransactionId) : undefined),
    [data.entries, entry],
  );
  const storedPayee = data.payees.find(({ id }) => id === entry?.payeeId);
  const protectedSplit = Boolean(linked?.parentTransactionId || children.some(({ kind }) => kind === "transfer"));
  const isOpeningBalance = entry?.kind === "opening_balance";
  const isReconciled = entry?.status === "reconciled";

  const [state, action, pending] = useApplyChange();
  const [deleteState, deleteAction, deleting] = useApplyChange();
  const { confirming: confirmDelete, confirm, reset: cancelDelete } = useConfirm();

  const payeeInputRef = useRef<HTMLInputElement>(null);

  const [date, setDate] = useState(entry?.date ?? defaultDate);
  const [accountId, setAccountId] = useState(() => {
    if (entry) return entry.accountId;
    const open = accountGroups.flatMap((g) => g.accounts).filter((a) => !a.closed);
    return open.find((a) => a.id === initialAccountId)?.id ?? open[0]?.id ?? "";
  });

  const [transferAccountId, setTransferAccountId] = useState(linked?.accountId ?? "");
  const [payeeName, setPayeeName] = useState(storedPayee?.name ?? "");
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [categoryId, setCategoryId] = useState<string>(() => {
    if (children.length > 0) return "__split__";
    if (entry?.kind === "transfer") {
      const acc = data.accounts.find((a) => a.id === entry.accountId);
      return (acc?.onBudget ? entry.categoryId : linked?.categoryId) ?? "";
    }
    return entry?.categoryId ?? "";
  });
  const [categoryTouched, setCategoryTouched] = useState(Boolean(entry));
  const [payment, setPayment] = useState(() =>
    entry && entry.amount < 0 ? formatMoneyInput(Math.abs(entry.amount), symbol, decimals) : "",
  );
  const [deposit, setDeposit] = useState(() =>
    entry && entry.amount > 0 ? formatMoneyInput(entry.amount, symbol, decimals) : "",
  );
  const [cleared, setCleared] = useState(entry ? entry.status !== "uncleared" : false);
  const [splits, setSplits] = useState<SplitDraft[]>(() =>
    children.length > 0
      ? children.map((child, index) => ({
          id: index,
          categoryId: child.categoryId ?? "",
          payment: child.amount < 0 ? formatMoneyInput(Math.abs(child.amount), symbol, decimals) : "",
          deposit: child.amount > 0 ? formatMoneyInput(child.amount, symbol, decimals) : "",
          notes: child.notes,
        }))
      : [
          { id: 0, categoryId: "", payment: "", deposit: "", notes: "" },
          { id: 1, categoryId: "", payment: "", deposit: "", notes: "" },
        ],
  );

  const submittedDateRef = useRef(date);

  useEffect(() => {
    payeeInputRef.current?.focus();
  }, []);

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
      setSplits([
        { id: 0, categoryId: "", payment: "", deposit: "", notes: "" },
        { id: 1, categoryId: "", payment: "", deposit: "", notes: "" },
      ]);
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

  const totalMinor = useMemo(() => {
    if (payment.trim()) {
      const val = tryEvaluateMoneyMagnitude(payment, decimals, symbol);
      return val !== null ? -val : null;
    }
    if (deposit.trim()) {
      return tryEvaluateMoneyMagnitude(deposit, decimals, symbol);
    }
    return null;
  }, [payment, deposit, decimals, symbol]);

  const splitRemaining = useMemo(() => {
    if (categoryId !== "__split__" || totalMinor === null) return null;
    const sum = sumMoney(
      splits.map((row) => {
        if (row.payment.trim()) return -(tryEvaluateMoneyMagnitude(row.payment, decimals, symbol) ?? 0);
        if (row.deposit.trim()) return tryEvaluateMoneyMagnitude(row.deposit, decimals, symbol) ?? 0;
        return 0;
      }),
    );
    return totalMinor - sum;
  }, [categoryId, totalMinor, splits, decimals, symbol]);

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
        for (const row of splits) {
          formData.append("splitCategory", row.categoryId);
          if (row.payment.trim()) {
            const val = tryEvaluateMoneyMagnitude(row.payment, decimals, symbol);
            formData.append("splitAmount", val !== null ? formatMoneyInput(-val, symbol, decimals) : `-(${row.payment})`);
          } else {
            const val = tryEvaluateMoneyMagnitude(row.deposit, decimals, symbol);
            formData.append("splitAmount", val !== null ? formatMoneyInput(val, symbol, decimals) : row.deposit);
          }
          formData.append("splitNotes", row.notes);
        }
      } else {
        formData.set("categoryId", categoryId);
      }
    }

    startTransition(() => action(formData));
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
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

  const error = state.error ?? deleteState.error;

  return (
    <>
      <tr className="inline-entry-row" onKeyDown={handleKeyDown}>
        <td>
          <DateField
            ariaLabel={t.common.date}
            value={date}
            disabled={protectedSplit}
            onChange={setDate}
          />
        </td>
        <td>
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
        <td>
          <input
            type="text"
            aria-label={t.common.notes}
            placeholder={t.common.notes}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </td>
        {showAccountColumn && (
          <td>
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
        <td>
          <Combobox
            compact
            value={categoryId}
            displayValue={categoryDisplay}
            groups={categoryOptions}
            disabled={protectedSplit || isOpeningBalance || (isTransfer && !transferNeedsCategory)}
            placeholder={isTransfer && !transferNeedsCategory ? t.ledger.transferPrefix : t.common.category}
            ariaLabel={t.common.category}
            onSelect={(val) => {
              setCategoryTouched(true);
              setCategoryId(val);
            }}
          />
        </td>
        <td className="ledger-payment">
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
        <td className="ledger-deposit">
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
        <td>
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
        </td>
        <td>
          <div className="inline-entry-actions">
            {!confirmDelete && <button type="button" className="button primary inline-save" disabled={pending || deleting} onClick={submitRow}>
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
        </td>
      </tr>

      {!isTransfer && categoryId === "__split__" && !protectedSplit && (
        <SplitEditor data={data} splits={splits} onChange={setSplits} remaining={splitRemaining} colSpan={colSpan} symbol={symbol} decimals={decimals} />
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
