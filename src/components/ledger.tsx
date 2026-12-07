"use client";

import Link from "next/link";
import { Fragment, startTransition, useActionState, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ArrowDownUp, ArrowLeftRight, Check, ChevronDown, ListFilter, Lock, Plus, Search, Trash2, X } from "lucide-react";
import { flexRender, getCoreRowModel, getFilteredRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState } from "@tanstack/react-table";
import { applyChange, type FormState } from "@/app/actions";
import type { AccountPickerGroup } from "@/db/accountSidebar";
import type { ledgerWorkspace } from "@/db/ledger";
import { runningLedgerBalance } from "@/domain/ledgerBalance";
import { formatMoney, sumMoney, tryEvaluateMoneyExpression } from "@/domain/money";
import { AccountOptions } from "./account-options";
import { buildCategoryGroups, buildPayeeGroups, Combobox } from "./combobox";
import { accountSelectGroups, CustomSelect } from "./custom-select";
import { dayLabel, EmptyState } from "./page";
import { QuickTransactionForm } from "./quick-transaction-form";
import { ReconcileAccount } from "./reconcile-account";

type LedgerData = ReturnType<typeof ledgerWorkspace>;
type Entry = LedgerData["entries"][number];
type LedgerRow = Entry & { accountName: string; payeeName: string; categoryName: string };
type SplitDraft = { id: number; categoryId: string; payment: string; deposit: string; notes: string };

const statuses = { uncleared: "Uncleared", cleared: "Cleared", reconciled: "Reconciled" };

function useIsMobile(breakpoint = 760) {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const media = window.matchMedia(`(max-width: ${breakpoint}px)`);
    const update = () => setMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [breakpoint]);
  return mobile;
}

function InlineEntryRow({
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

  const [state, action, pending] = useActionState<FormState, FormData>(applyChange, {});
  const [deleteState, deleteAction, deleting] = useActionState<FormState, FormData>(applyChange, {});
  const [confirmDelete, setConfirmDelete] = useState(false);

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
    entry && entry.amount < 0 ? formatMoney(Math.abs(entry.amount), "", decimals, false) : "",
  );
  const [deposit, setDeposit] = useState(() =>
    entry && entry.amount > 0 ? formatMoney(entry.amount, "", decimals, false) : "",
  );
  const [cleared, setCleared] = useState(entry ? entry.status !== "uncleared" : false);
  const [splits, setSplits] = useState<SplitDraft[]>(() =>
    children.length > 0
      ? children.map((child, index) => ({
          id: index,
          categoryId: child.categoryId ?? "",
          payment: child.amount < 0 ? formatMoney(Math.abs(child.amount), "", decimals, false) : "",
          deposit: child.amount > 0 ? formatMoney(child.amount, "", decimals, false) : "",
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

  useEffect(() => {
    if (deleteState.success) {
      onClose();
      return;
    }
    if (state.success) {
      if (isNew) {
        const keepDate = submittedDateRef.current;
        onSavedNew(keepDate);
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
      }),
    [data.accounts, data.payees, accountId, linked?.accountId, isOpeningBalance, entry, transferAccountId],
  );

  const categoryOptions = useMemo(
    () =>
      buildCategoryGroups({
        categories: data.categories,
        categoryGroups: data.categoryGroups,
        selectedCategoryId: categoryId === "__split__" ? null : categoryId,
        allowSplit: !isTransfer && !isOpeningBalance,
      }),
    [data.categories, data.categoryGroups, categoryId, isTransfer, isOpeningBalance],
  );

  const payeeValue = transferAccountId ? `transfer:${transferAccountId}` : payeeName ? `payee:${payeeName}` : "";
  const payeeDisplay = transferAccountId
    ? `Transfer · ${targetAccount?.name ?? ""}`
    : payeeName;

  const categoryDisplay =
    isTransfer && !transferNeedsCategory
      ? "Transfer"
      : categoryId === "__split__"
        ? "Split transaction"
        : data.categories.find((c) => c.id === categoryId)?.name ?? "";

  const totalMinor = useMemo(() => {
    if (payment.trim()) {
      const val = tryEvaluateMoneyExpression(payment, decimals);
      return val !== null ? -val : null;
    }
    if (deposit.trim()) {
      return tryEvaluateMoneyExpression(deposit, decimals);
    }
    return null;
  }, [payment, deposit, decimals]);

  const splitRemaining = useMemo(() => {
    if (categoryId !== "__split__" || totalMinor === null) return null;
    const sum = sumMoney(
      splits.map((row) => {
        if (row.payment.trim()) return -(tryEvaluateMoneyExpression(row.payment, decimals) ?? 0);
        if (row.deposit.trim()) return tryEvaluateMoneyExpression(row.deposit, decimals) ?? 0;
        return 0;
      }),
    );
    return totalMinor - sum;
  }, [categoryId, totalMinor, splits, decimals]);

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
      formData.set("amount", formatMoney(entry.amount, "", decimals, false));
    } else if (payment.trim()) {
      const val = tryEvaluateMoneyExpression(payment, decimals);
      formData.set("amount", val !== null ? formatMoney(-val, "", decimals, false) : `-(${payment})`);
    } else if (deposit.trim()) {
      const val = tryEvaluateMoneyExpression(deposit, decimals);
      formData.set("amount", val !== null ? formatMoney(val, "", decimals, false) : deposit);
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
            const val = tryEvaluateMoneyExpression(row.payment, decimals);
            formData.append("splitAmount", val !== null ? formatMoney(-val, "", decimals, false) : `-(${row.payment})`);
          } else {
            const val = tryEvaluateMoneyExpression(row.deposit, decimals);
            formData.append("splitAmount", val !== null ? formatMoney(val, "", decimals, false) : row.deposit);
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
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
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
          <input
            type="date"
            aria-label="Date"
            value={date}
            disabled={protectedSplit}
            onChange={(event) => setDate(event.target.value)}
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
            placeholder="Payee or Transfer"
            ariaLabel="Payee"
            onSelect={handlePayeeSelect}
          />
        </td>
        <td>
          <input
            type="text"
            aria-label="Notes"
            placeholder="Notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </td>
        {showAccountColumn && (
          <td>
            <CustomSelect
              compact
              ariaLabel="Account"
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
            placeholder={isTransfer && !transferNeedsCategory ? "Transfer" : "Category"}
            ariaLabel="Category"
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
            aria-label="Payment"
            placeholder="0"
            disabled={protectedSplit}
            value={payment}
            onChange={(event) => {
              setPayment(event.target.value);
              if (event.target.value) setDeposit("");
            }}
            onBlur={() => {
              const val = tryEvaluateMoneyExpression(payment, decimals);
              if (val !== null) setPayment(formatMoney(Math.abs(val), "", decimals, false));
            }}
          />
        </td>
        <td className="ledger-deposit">
          <input
            type="text"
            inputMode="decimal"
            aria-label="Deposit"
            placeholder="0"
            disabled={protectedSplit}
            value={deposit}
            onChange={(event) => {
              setDeposit(event.target.value);
              if (event.target.value) setPayment("");
            }}
            onBlur={() => {
              const val = tryEvaluateMoneyExpression(deposit, decimals);
              if (val !== null) setDeposit(formatMoney(Math.abs(val), "", decimals, false));
            }}
          />
        </td>
        {hasRunningBalance && <td className="muted">—</td>}
        <td>
          {isReconciled ? (
            <span className="pill status reconciled">
              <Lock size={12} /> Reconciled
            </span>
          ) : (
            <button
              type="button"
              className={`pill status cleared-toggle ${cleared ? "cleared" : "uncleared"}`}
              aria-pressed={cleared}
              onClick={() => setCleared((prev) => !prev)}
            >
              {cleared && <Check size={13} />}
              {cleared ? "Cleared" : "Uncleared"}
            </button>
          )}
        </td>
        <td>
          <div className="inline-entry-actions">
            <button type="button" className="button primary inline-save" disabled={pending || deleting} onClick={submitRow}>
              {pending ? "…" : isNew ? "Add" : "Save"}
            </button>
            {entry && !isReconciled && entry.kind !== "utang" && !protectedSplit && (
              <button
                type="button"
                className="icon-button danger-text"
                aria-label={confirmDelete ? "Confirm delete transaction" : "Delete transaction"}
                title={confirmDelete ? "Click again to delete" : "Delete"}
                disabled={pending || deleting}
                onClick={handleDelete}
              >
                <Trash2 size={16} />
              </button>
            )}
            <button type="button" className="icon-button" aria-label="Cancel" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </td>
      </tr>

      {!isTransfer && categoryId === "__split__" && !protectedSplit && (
        <tr className="inline-split-row">
          <td colSpan={colSpan}>
            <div className="inline-split-box">
              <div className="split-header">
                <strong>Split breakdown</strong>
                {splitRemaining !== null && (
                  <span className={`pill ${splitRemaining === 0 ? "status cleared" : "status partial"}`}>
                    Remaining: {formatMoney(splitRemaining, symbol, decimals)}
                  </span>
                )}
              </div>
              {splits.map((row, index) => {
                const rowLabel = data.categories.find((c) => c.id === row.categoryId)?.name ?? "Uncategorized";
                return (
                  <div className="inline-split-item" key={row.id}>
                    <Combobox
                      compact
                      value={row.categoryId}
                      displayValue={rowLabel}
                      groups={buildCategoryGroups({
                        categories: data.categories,
                        categoryGroups: data.categoryGroups,
                        selectedCategoryId: row.categoryId,
                        allowSplit: false,
                      })}
                      ariaLabel={`Split ${index + 1} category`}
                      onSelect={(val) =>
                        setSplits(splits.map((s) => (s.id === row.id ? { ...s, categoryId: val } : s)))
                      }
                    />
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label={`Split ${index + 1} payment`}
                      placeholder="Payment"
                      value={row.payment}
                      onChange={(event) =>
                        setSplits(
                          splits.map((s) =>
                            s.id === row.id ? { ...s, payment: event.target.value, deposit: event.target.value ? "" : s.deposit } : s,
                          ),
                        )
                      }
                      onBlur={() => {
                        const val = tryEvaluateMoneyExpression(row.payment, decimals);
                        if (val !== null) {
                          setSplits(
                            splits.map((s) =>
                              s.id === row.id ? { ...s, payment: formatMoney(Math.abs(val), "", decimals, false) } : s,
                            ),
                          );
                        }
                      }}
                    />
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label={`Split ${index + 1} deposit`}
                      placeholder="Deposit"
                      value={row.deposit}
                      onChange={(event) =>
                        setSplits(
                          splits.map((s) =>
                            s.id === row.id ? { ...s, deposit: event.target.value, payment: event.target.value ? "" : s.payment } : s,
                          ),
                        )
                      }
                      onBlur={() => {
                        const val = tryEvaluateMoneyExpression(row.deposit, decimals);
                        if (val !== null) {
                          setSplits(
                            splits.map((s) =>
                              s.id === row.id ? { ...s, deposit: formatMoney(Math.abs(val), "", decimals, false) } : s,
                            ),
                          );
                        }
                      }}
                    />
                    <input
                      type="text"
                      aria-label={`Split ${index + 1} notes`}
                      placeholder="Notes"
                      value={row.notes}
                      onChange={(event) =>
                        setSplits(splits.map((s) => (s.id === row.id ? { ...s, notes: event.target.value } : s)))
                      }
                    />
                    <button
                      className="icon-button"
                      type="button"
                      disabled={splits.length <= 2}
                      onClick={() => setSplits(splits.filter((s) => s.id !== row.id))}
                      aria-label={`Remove split ${index + 1}`}
                    >
                      <X size={16} />
                    </button>
                  </div>
                );
              })}
              <button
                className="button secondary"
                type="button"
                onClick={() =>
                  setSplits([
                    ...splits,
                    { id: Math.max(...splits.map((s) => s.id)) + 1, categoryId: "", payment: "", deposit: "", notes: "" },
                  ])
                }
              >
                <Plus size={15} /> Add split
              </button>
            </div>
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

export function Ledger({
  data,
  accountGroups,
  initialAccount,
  today,
  symbol,
  decimals,
  reconciledDates,
}: {
  data: LedgerData;
  accountGroups: AccountPickerGroup[];
  initialAccount?: string;
  today: string;
  symbol: string;
  decimals: number;
  reconciledDates: Record<string, string | null>;
}) {
  const isMobile = useIsMobile();
  const [accountId, setAccountId] = useState(initialAccount ?? "");
  const [status, setStatus] = useState("");
  const [filter, setFilter] = useState("");
  const [sorting, setSorting] = useState<SortingState>([{ id: "date", desc: true }]);
  const [editing, setEditing] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [lastEntryDate, setLastEntryDate] = useState(today);
  const [toggleState, toggleAction, toggling] = useActionState<FormState, FormData>(applyChange, {});

  const selected = data.accounts.find(({ id }) => id === accountId);
  const hasOpenAccount = data.accounts.some(({ closed }) => !closed);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== "n" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)) return;
      if (!hasOpenAccount) return;
      event.preventDefault();
      setEditing("new");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hasOpenAccount]);

  const accountRows = useMemo(() => {
    const accounts = new Map(data.accounts.map(({ id, name }) => [id, name]));
    const categories = new Map(data.categories.map(({ id, name }) => [id, name]));
    const payees = new Map(data.payees.map(({ id, name }) => [id, name]));
    const byId = new Map(data.entries.map((entry) => [entry.id, entry]));
    return data.entries
      .filter((row) => !row.parentTransactionId && (!accountId || row.accountId === accountId))
      .map((row): LedgerRow => {
        const counterpart = row.transferTransactionId && byId.get(row.transferTransactionId);
        return {
          ...row,
          accountName: accounts.get(row.accountId) ?? "",
          payeeName:
            (row.payeeId && payees.get(row.payeeId)) ||
            (counterpart && `Transfer · ${accounts.get(counterpart.accountId) ?? ""}`) ||
            (row.kind === "utang" && "Utang") ||
            (row.kind === "opening_balance" && "Opening balance") ||
            "",
          categoryName: row.isSplitParent
            ? "Split"
            : (row.categoryId && categories.get(row.categoryId)) || (row.kind === "utang" ? "Loan activity" : ""),
        };
      });
  }, [data, accountId]);

  const rows = useMemo(() => (status ? accountRows.filter((row) => row.status === status) : accountRows), [accountRows, status]);
  const running = useMemo(() => (selected ? runningLedgerBalance(accountRows, today) : null), [accountRows, today, selected]);
  const lastReconciled = selected ? reconciledDates[selected.id] : null;

  const columns = useMemo<ColumnDef<LedgerRow>[]>(
    () => [
      {
        accessorKey: "date",
        header: "Date",
        sortingFn: (left, right) => left.original.date.localeCompare(right.original.date) || left.original.id.localeCompare(right.original.id),
        cell: ({ row }) => (
          <>
            <time dateTime={row.original.date}>{row.original.date}</time>
            {row.original.date >= today && (
              <small className="ledger-date-hint">{row.original.date === today ? "Today" : "Upcoming"}</small>
            )}
          </>
        ),
      },
      {
        accessorKey: "payeeName",
        header: "Payee",
        cell: ({ row }) => <strong>{row.original.payeeName || "—"}</strong>,
      },
      {
        accessorKey: "notes",
        header: "Notes",
        cell: ({ row }) => (row.original.notes ? <span className="ledger-note">{row.original.notes}</span> : <span className="muted">—</span>),
      },
      ...(!selected ? [{ accessorKey: "accountName", header: "Account" } satisfies ColumnDef<LedgerRow>] : []),
      {
        accessorKey: "categoryName",
        header: "Category",
        cell: ({ row }) =>
          row.original.isSplitParent ? (
            <button
              className="button subtle split-toggle"
              type="button"
              onClick={() => setExpanded(expanded === row.original.id ? null : row.original.id)}
              aria-expanded={expanded === row.original.id}
            >
              <ChevronDown size={15} /> Split
            </button>
          ) : (
            row.original.categoryName || "—"
          ),
      },
      {
        id: "payment",
        accessorFn: (row) => (row.amount < 0 ? Math.abs(row.amount) : 0),
        header: "Payment",
        cell: ({ row }) =>
          row.original.amount < 0 ? (
            <span className="number">{formatMoney(Math.abs(row.original.amount), symbol, decimals)}</span>
          ) : null,
      },
      {
        id: "deposit",
        accessorFn: (row) => (row.amount > 0 ? row.amount : 0),
        header: "Deposit",
        cell: ({ row }) =>
          row.original.amount > 0 ? (
            <span className="number color-positive">{formatMoney(row.original.amount, symbol, decimals)}</span>
          ) : null,
      },
      ...(running
        ? [
            {
              id: "running-balance",
              header: "Balance",
              enableSorting: false,
              cell: ({ row }) => (
                <span className="number">{formatMoney(running.byTransaction.get(row.original.id)!, symbol, decimals)}</span>
              ),
            } satisfies ColumnDef<LedgerRow>,
          ]
        : []),
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          if (row.original.status === "reconciled" || row.original.kind === "utang") {
            return (
              <span className={`pill status ${row.original.status}`}>
                {row.original.status === "reconciled" && <Lock size={12} />}
                {statuses[row.original.status]}
              </span>
            );
          }
          return (
            <button
              type="button"
              className={`pill status cleared-toggle ${row.original.status}`}
              disabled={toggling}
              title="Click to toggle cleared status"
              onClick={() => {
                const formData = new FormData();
                formData.set("operation", "ledger-toggle-status");
                formData.set("id", row.original.id);
                startTransition(() => toggleAction(formData));
              }}
            >
              {row.original.status === "cleared" && <Check size={13} />}
              {statuses[row.original.status]}
            </button>
          );
        },
      },
      {
        id: "edit",
        header: "",
        cell: ({ row }) =>
          row.original.kind === "utang" ? null : (
            <button
              className="icon-button ledger-edit"
              type="button"
              onClick={() => setEditing(editing === row.original.id ? null : row.original.id)}
              aria-label={`Edit ${row.original.payeeName || "transaction"} on ${row.original.date}`}
            >
              Edit
            </button>
          ),
      },
    ],
    [decimals, editing, expanded, running, selected, symbol, today, toggling, toggleAction],
  );

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting, globalFilter: filter },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    globalFilterFn: (row, _key, value: string) => {
      const entry = row.original;
      return [
        entry.date,
        entry.payeeName,
        entry.accountName,
        entry.categoryName,
        entry.notes,
        formatMoney(Math.abs(entry.amount), symbol, decimals),
      ]
        .join(" ")
        .toLowerCase()
        .includes(value.toLowerCase().trim());
    },
    getRowId: (row) => row.id,
  });

  const renderedRows = table.getRowModel().rows;
  const [page, setPage] = useState(0);
  const pageSize = 35;
  const currentPage = Math.min(page, Math.max(0, Math.ceil(renderedRows.length / pageSize) - 1));
  const editingEntry = editing && editing !== "new" ? data.entries.find((e) => e.id === editing) : undefined;

  return (
    <section className="panel">
      <header className="panel-header">
        <div>
          <h2>{selected?.name ?? "All accounts"}</h2>
          {selected && running ? (
            <>
              <p>
                <strong className="number">{formatMoney(running.todayBalance, symbol, decimals)}</strong> today
                {selected.balance !== running.todayBalance && (
                  <>
                    {" "}
                    · <span className="number">{formatMoney(selected.balance, symbol, decimals)}</span> including upcoming entries
                  </>
                )}
              </p>
              {lastReconciled && <p>Last reconciled through {dayLabel(lastReconciled, true)}</p>}
            </>
          ) : (
            <p>Search, sort, or press N to add a transaction.</p>
          )}
        </div>
        <div className="header-actions">
          <Link
            className="button secondary"
            href={selected && !selected.closed ? `/ledger/import?account=${encodeURIComponent(selected.id)}` : "/ledger/import"}
          >
            Import statement
          </Link>
          <Link
            className="button secondary"
            href={selected && !selected.closed ? `/forecast?account=${encodeURIComponent(selected.id)}` : "/forecast"}
          >
            Account forecast
          </Link>
          {selected && (
            <ReconcileAccount
              key={selected.id}
              accountId={selected.id}
              accountName={selected.name}
              today={today}
              symbol={symbol}
              decimals={decimals}
              entries={accountRows.map((entry) => ({ ...entry, label: entry.payeeName || entry.notes || "Transaction" }))}
            />
          )}
          <button
            type="button"
            className="button primary"
            disabled={!hasOpenAccount}
            onClick={() => setEditing(editing === "new" ? null : "new")}
          >
            <Plus size={17} /> Transaction
          </button>
        </div>
      </header>

      {toggleState.error && (
        <div className="ledger-banner">
          <p className="form-error" role="alert">
            {toggleState.error}
          </p>
        </div>
      )}

      {isMobile && editing && (
        <div className="entry-editor mobile-only-editor">
          <div className="entry-heading">
            <h3>{editing === "new" ? "New transaction" : "Edit transaction"}</h3>
            <button type="button" className="icon-button" aria-label="Close editor" onClick={() => setEditing(null)}>
              <X size={19} />
            </button>
          </div>
          <QuickTransactionForm
            key={editing}
            accounts={data.accounts}
            accountGroups={accountGroups}
            payees={data.payees}
            categories={data.categories}
            categoryGroups={data.categoryGroups}
            payeeRules={data.payeeRules}
            today={lastEntryDate}
            symbol={symbol}
            decimals={decimals}
            initialAccountId={accountId || undefined}
            entry={editingEntry}
            childrenEntries={editingEntry ? data.entries.filter((e) => e.parentTransactionId === editingEntry.id) : []}
            linkedEntry={
              editingEntry?.transferTransactionId
                ? data.entries.find((e) => e.id === editingEntry.transferTransactionId)
                : undefined
            }
            onSuccess={() => setEditing(null)}
            onCancel={() => setEditing(null)}
          />
        </div>
      )}

      <div className="ledger-toolbar">
        <label className="search-box">
          <Search size={17} />
          <input
            aria-label="Search transactions"
            placeholder="Search transactions"
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value);
              setPage(0);
            }}
          />
        </label>
        <CustomSelect
          ariaLabel="Filter by account"
          leadingIcon={<ListFilter size={16} />}
          value={accountId}
          options={[{ value: "", label: "All accounts" }]}
          groups={accountSelectGroups(accountGroups)}
          onChange={(next) => {
            setAccountId(next);
            setPage(0);
          }}
        />
        <CustomSelect
          ariaLabel="Filter by status"
          value={status}
          options={[
            { value: "", label: "All statuses" },
            ...Object.entries(statuses).map(([value, label]) => ({ value, label })),
          ]}
          onChange={(next) => {
            setStatus(next);
            setPage(0);
          }}
        />
      </div>

      {!renderedRows.length && editing !== "new" ? (
        <EmptyState title={data.accounts.length ? "No matching transactions" : "Create an account to start recording transactions"} />
      ) : (
        <div className="table-scroll">
          <table className="ledger-table">
            <thead>
              {table.getHeaderGroups().map((group) => (
                <tr key={group.id}>
                  {group.headers.map((header) => (
                    <th
                      key={header.id}
                      scope="col"
                      className={
                        header.id === "payment"
                          ? "ledger-payment"
                          : header.id === "deposit"
                            ? "ledger-deposit"
                            : header.id === "running-balance"
                              ? "ledger-running-balance"
                              : undefined
                      }
                      aria-sort={
                        header.column.getIsSorted() === "asc"
                          ? "ascending"
                          : header.column.getIsSorted() === "desc"
                            ? "descending"
                            : undefined
                      }
                    >
                      {header.column.getCanSort() ? (
                        <button type="button" onClick={header.column.getToggleSortingHandler()}>
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          <ArrowDownUp size={12} />
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody>
              {!isMobile && editing === "new" && (
                <InlineEntryRow
                  key="new-inline"
                  data={data}
                  accountGroups={accountGroups}
                  initialAccountId={accountId || undefined}
                  defaultDate={lastEntryDate}
                  showAccountColumn={!selected}
                  hasRunningBalance={Boolean(running)}
                  colSpan={columns.length}
                  symbol={symbol}
                  decimals={decimals}
                  onSavedNew={(dateUsed) => setLastEntryDate(dateUsed)}
                  onClose={() => setEditing(null)}
                />
              )}
              {renderedRows.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map((row) => (
                <Fragment key={row.id}>
                  {!isMobile && editing === row.id ? (
                    <InlineEntryRow
                      key={`edit-${row.id}`}
                      data={data}
                      accountGroups={accountGroups}
                      entry={row.original}
                      defaultDate={row.original.date}
                      showAccountColumn={!selected}
                      hasRunningBalance={Boolean(running)}
                      colSpan={columns.length}
                      symbol={symbol}
                      decimals={decimals}
                      onSavedNew={() => setEditing(null)}
                      onClose={() => setEditing(null)}
                    />
                  ) : (
                    <tr>
                      {row.getVisibleCells().map((cell) => (
                        <td className={`ledger-${cell.column.id}`} key={cell.id}>
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  )}
                  {expanded === row.id &&
                    data.entries
                      .filter(({ parentTransactionId }) => parentTransactionId === row.id)
                      .map((child) => (
                        <tr className="split-detail" key={child.id}>
                          <td />
                          <td>
                            <ArrowLeftRight size={14} /> {child.notes || "Split item"}
                          </td>
                          <td />
                          {!selected && <td />}
                          <td>{data.categories.find(({ id }) => id === child.categoryId)?.name ?? "Uncategorized"}</td>
                          <td className="ledger-payment number">
                            {child.amount < 0 ? formatMoney(Math.abs(child.amount), symbol, decimals) : ""}
                          </td>
                          <td className="ledger-deposit number color-positive">
                            {child.amount > 0 ? formatMoney(child.amount, symbol, decimals) : ""}
                          </td>
                          {running && <td />}
                          <td colSpan={2} />
                        </tr>
                      ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {renderedRows.length > pageSize && (
        <div className="pagination">
          <span>
            {currentPage * pageSize + 1}–{Math.min(renderedRows.length, (currentPage + 1) * pageSize)} of {renderedRows.length}
          </span>
          <button className="button secondary" type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>
            Previous
          </button>
          <button
            className="button secondary"
            type="button"
            disabled={(currentPage + 1) * pageSize >= renderedRows.length}
            onClick={() => setPage(currentPage + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
