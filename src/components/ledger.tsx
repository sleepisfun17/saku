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
import { useLocale } from "@/i18n/client";
import { buildCategoryGroups, buildPayeeGroups, Combobox } from "./combobox";
import { accountSelectGroups, CustomSelect } from "./custom-select";
import { dayLabel, EmptyState } from "./page";
import { QuickTransactionForm } from "./quick-transaction-form";
import { ReconcileAccount } from "./reconcile-account";

type LedgerData = ReturnType<typeof ledgerWorkspace>;
type Entry = LedgerData["entries"][number];
type LedgerRow = Entry & { accountName: string; payeeName: string; categoryName: string };
type SplitDraft = { id: number; categoryId: string; payment: string; deposit: string; notes: string };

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
            aria-label={t.common.date}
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
              const val = tryEvaluateMoneyExpression(payment, decimals);
              if (val !== null) setPayment(formatMoney(Math.abs(val), "", decimals, false));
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
              const val = tryEvaluateMoneyExpression(deposit, decimals);
              if (val !== null) setDeposit(formatMoney(Math.abs(val), "", decimals, false));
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
            <button type="button" className="button primary inline-save" disabled={pending || deleting} onClick={submitRow}>
              {pending ? "…" : isNew ? t.ledger.add : t.common.save}
            </button>
            {entry && !isReconciled && entry.kind !== "utang" && !protectedSplit && (
              <button
                type="button"
                className="icon-button danger-text"
                aria-label={confirmDelete ? t.common.confirmDelete : t.common.delete}
                title={confirmDelete ? t.common.confirmDelete : t.common.delete}
                disabled={pending || deleting}
                onClick={handleDelete}
              >
                <Trash2 size={16} />
              </button>
            )}
            <button type="button" className="icon-button" aria-label={t.common.cancel} onClick={onClose}>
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
                <strong>{t.ledger.splitBreakdown}</strong>
                {splitRemaining !== null && (
                  <span className={`pill ${splitRemaining === 0 ? "status cleared" : "status partial"}`}>
                    {t.ledger.remaining}: {formatMoney(splitRemaining, symbol, decimals)}
                  </span>
                )}
              </div>
              {splits.map((row, index) => {
                const rowLabel = data.categories.find((c) => c.id === row.categoryId)?.name ?? t.common.uncategorized;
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
                        labels: {
                          options: t.ledger.optionsGroup,
                          split: t.ledger.splitTransaction,
                          uncategorized: t.common.uncategorized,
                        },
                      })}
                      ariaLabel={`${t.ledger.splitBadge} ${index + 1} ${t.common.category}`}
                      onSelect={(val) =>
                        setSplits(splits.map((s) => (s.id === row.id ? { ...s, categoryId: val } : s)))
                      }
                    />
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label={`${t.ledger.splitBadge} ${index + 1} ${t.ledger.payment}`}
                      placeholder={t.ledger.payment}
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
                      aria-label={`${t.ledger.splitBadge} ${index + 1} ${t.ledger.deposit}`}
                      placeholder={t.ledger.deposit}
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
                      aria-label={`${t.ledger.splitBadge} ${index + 1} ${t.common.notes}`}
                      placeholder={t.common.notes}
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
                <Plus size={15} /> {t.ledger.addSplit}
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
  const { locale, t } = useLocale();
  const statuses = useMemo(
    () => ({ uncleared: t.ledger.uncleared, cleared: t.ledger.cleared, reconciled: t.ledger.reconciled }),
    [t],
  );
  const isMobile = useIsMobile();
  const [accountId, setAccountId] = useState(initialAccount ?? "");
  const [status, setStatus] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [payeeFilter, setPayeeFilter] = useState("");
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
            (counterpart && `${t.ledger.transferPrefix} · ${accounts.get(counterpart.accountId) ?? ""}`) ||
            (row.kind === "utang" && t.ledger.loanLabel) ||
            (row.kind === "opening_balance" && t.ledger.openingBalance) ||
            "",
          categoryName: row.isSplitParent
            ? t.ledger.splitBadge
            : (row.categoryId && categories.get(row.categoryId)) || (row.kind === "utang" ? t.ledger.loanActivity : ""),
        };
      });
  }, [data, accountId, t]);

  const splitChildrenByParent = useMemo(() => {
    const map = new Map<string, Entry[]>();
    for (const entry of data.entries) {
      if (!entry.parentTransactionId) continue;
      const list = map.get(entry.parentTransactionId) ?? [];
      list.push(entry);
      map.set(entry.parentTransactionId, list);
    }
    return map;
  }, [data.entries]);

  const categoryFilterGroups = useMemo(() => {
    const byGroup = new Map<string, { value: string; label: string }[]>();
    for (const cat of data.categories) {
      if (cat.hidden) continue;
      const list = byGroup.get(cat.groupId) ?? [];
      list.push({ value: cat.id, label: cat.name });
      byGroup.set(cat.groupId, list);
    }
    return data.categoryGroups
      .filter((g) => !g.hidden && byGroup.has(g.id))
      .map((g) => ({ label: g.name, options: byGroup.get(g.id)! }));
  }, [data.categories, data.categoryGroups]);

  const payeeFilterOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: { value: string; label: string }[] = [
      { value: "", label: t.ledger.allPayees },
      { value: "__transfers__", label: t.ledger.transfersGroup },
    ];
    for (const payee of data.payees) {
      if (payee.transferAccountId) continue;
      const label = payee.name.trim();
      if (!label) continue;
      const key = label.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      options.push({ value: key, label });
    }
    return options;
  }, [data.payees, t]);

  const rows = useMemo(() => {
    return accountRows.filter((row) => {
      if (status && row.status !== status) return false;
      if (categoryFilter) {
        if (categoryFilter === "__uncategorized__") {
          if (row.isSplitParent || row.categoryId) return false;
        } else if (categoryFilter === "__split__") {
          if (!row.isSplitParent) return false;
        } else {
          const children = row.isSplitParent ? splitChildrenByParent.get(row.id) ?? [] : [];
          if (row.categoryId !== categoryFilter && !children.some((c) => c.categoryId === categoryFilter)) {
            return false;
          }
        }
      }
      if (payeeFilter) {
        if (payeeFilter === "__transfers__") {
          if (row.kind !== "transfer") return false;
        } else if (row.payeeName.trim().toLowerCase() !== payeeFilter) {
          return false;
        }
      }
      return true;
    });
  }, [accountRows, status, categoryFilter, payeeFilter, splitChildrenByParent]);

  const hasActiveFilters = Boolean(filter || status || categoryFilter || payeeFilter || accountId !== (initialAccount ?? ""));
  const running = useMemo(() => (selected ? runningLedgerBalance(accountRows, today) : null), [accountRows, today, selected]);
  const lastReconciled = selected ? reconciledDates[selected.id] : null;

  const columns = useMemo<ColumnDef<LedgerRow>[]>(
    () => [
      {
        accessorKey: "date",
        header: t.common.date,
        sortingFn: (left, right) => left.original.date.localeCompare(right.original.date) || left.original.id.localeCompare(right.original.id),
        cell: ({ row }) => (
          <>
            <time dateTime={row.original.date}>{row.original.date}</time>
            {row.original.date >= today && (
              <small className="ledger-date-hint">{row.original.date === today ? t.common.today : t.common.upcoming}</small>
            )}
          </>
        ),
      },
      {
        accessorKey: "payeeName",
        header: t.common.payee,
        cell: ({ row }) => <strong>{row.original.payeeName || "—"}</strong>,
      },
      {
        accessorKey: "notes",
        header: t.common.notes,
        cell: ({ row }) => (row.original.notes ? <span className="ledger-note">{row.original.notes}</span> : <span className="muted">—</span>),
      },
      ...(!selected ? [{ accessorKey: "accountName", header: t.common.account } satisfies ColumnDef<LedgerRow>] : []),
      {
        accessorKey: "categoryName",
        header: t.common.category,
        cell: ({ row }) =>
          row.original.isSplitParent ? (
            <button
              className="button subtle split-toggle"
              type="button"
              onClick={() => setExpanded(expanded === row.original.id ? null : row.original.id)}
              aria-expanded={expanded === row.original.id}
            >
              <ChevronDown size={15} /> {t.ledger.splitBadge}
            </button>
          ) : (
            row.original.categoryName || "—"
          ),
      },
      {
        id: "payment",
        accessorFn: (row) => (row.amount < 0 ? Math.abs(row.amount) : 0),
        header: t.ledger.payment,
        cell: ({ row }) =>
          row.original.amount < 0 ? (
            <span className="number">{formatMoney(Math.abs(row.original.amount), symbol, decimals)}</span>
          ) : null,
      },
      {
        id: "deposit",
        accessorFn: (row) => (row.amount > 0 ? row.amount : 0),
        header: t.ledger.deposit,
        cell: ({ row }) =>
          row.original.amount > 0 ? (
            <span className="number color-positive">{formatMoney(row.original.amount, symbol, decimals)}</span>
          ) : null,
      },
      ...(running
        ? [
            {
              id: "running-balance",
              header: t.ledger.balance,
              enableSorting: false,
              cell: ({ row }) => (
                <span className="number">{formatMoney(running.byTransaction.get(row.original.id)!, symbol, decimals)}</span>
              ),
            } satisfies ColumnDef<LedgerRow>,
          ]
        : []),
      {
        accessorKey: "status",
        header: t.common.status,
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
              title={t.ledger.clickToToggleCleared}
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
              aria-label={`${t.common.edit} ${row.original.payeeName || ""} ${row.original.date}`}
            >
              {t.common.edit}
            </button>
          ),
      },
    ],
    [decimals, editing, expanded, running, selected, statuses, symbol, t, today, toggling, toggleAction],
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
          <h2>{selected?.name ?? t.common.allAccounts}</h2>
          {selected && running ? (
            <>
              <p>
                <strong className="number">{formatMoney(running.todayBalance, symbol, decimals)}</strong> {t.ledger.todayWord}
                {selected.balance !== running.todayBalance && (
                  <>
                    {" "}
                    · <span className="number">{formatMoney(selected.balance, symbol, decimals)}</span> {t.ledger.includingUpcoming}
                  </>
                )}
              </p>
              {lastReconciled && <p>{t.ledger.lastReconciled} {dayLabel(lastReconciled, true, locale)}</p>}
            </>
          ) : (
            <p>{t.ledger.subtitleAll}</p>
          )}
        </div>
        <div className="header-actions">
          <Link
            className="button secondary"
            href={selected && !selected.closed ? `/ledger/import?account=${encodeURIComponent(selected.id)}` : "/ledger/import"}
          >
            {t.ledger.importStatement}
          </Link>
          <Link
            className="button secondary"
            href={selected && !selected.closed ? `/forecast?account=${encodeURIComponent(selected.id)}` : "/forecast"}
          >
            {t.ledger.accountForecast}
          </Link>
          {selected && (
            <ReconcileAccount
              key={selected.id}
              accountId={selected.id}
              accountName={selected.name}
              today={today}
              symbol={symbol}
              decimals={decimals}
              entries={accountRows.map((entry) => ({ ...entry, label: entry.payeeName || entry.notes || t.ledger.newTransactionBtn }))}
            />
          )}
          <button
            type="button"
            className="button primary"
            disabled={!hasOpenAccount}
            onClick={() => setEditing(editing === "new" ? null : "new")}
          >
            <Plus size={17} /> {t.ledger.newTransactionBtn}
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
            <h3>{editing === "new" ? t.ledger.newTransactionTitle : t.ledger.editTransactionTitle}</h3>
            <button type="button" className="icon-button" aria-label={t.common.closeEditor} onClick={() => setEditing(null)}>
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
            aria-label={t.ledger.searchPlaceholder}
            placeholder={t.ledger.searchPlaceholder}
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value);
              setPage(0);
            }}
          />
        </label>
        <CustomSelect
          ariaLabel={t.ledger.filterByAccount}
          leadingIcon={<ListFilter size={16} />}
          value={accountId}
          options={[{ value: "", label: t.common.allAccounts }]}
          groups={accountSelectGroups(accountGroups)}
          onChange={(next) => {
            setAccountId(next);
            setPage(0);
          }}
        />
        <CustomSelect
          ariaLabel={t.ledger.filterByPayee}
          value={payeeFilter}
          options={payeeFilterOptions}
          onChange={(next) => {
            setPayeeFilter(next);
            setPage(0);
          }}
        />
        <CustomSelect
          ariaLabel={t.ledger.filterByCategory}
          value={categoryFilter}
          options={[
            { value: "", label: t.ledger.allCategories },
            { value: "__uncategorized__", label: t.common.uncategorized },
            { value: "__split__", label: t.ledger.splitBadge },
          ]}
          groups={categoryFilterGroups}
          onChange={(next) => {
            setCategoryFilter(next);
            setPage(0);
          }}
        />
        <CustomSelect
          ariaLabel={t.ledger.filterByStatus}
          value={status}
          options={[
            { value: "", label: t.ledger.allStatuses },
            ...Object.entries(statuses).map(([value, label]) => ({ value, label })),
          ]}
          onChange={(next) => {
            setStatus(next);
            setPage(0);
          }}
        />
        {hasActiveFilters && (
          <button
            type="button"
            className="button subtle"
            onClick={() => {
              setFilter("");
              setStatus("");
              setCategoryFilter("");
              setPayeeFilter("");
              setAccountId(initialAccount ?? "");
              setPage(0);
            }}
          >
            <X size={15} /> {t.ledger.clearFilters}
          </button>
        )}
      </div>

      {!renderedRows.length && editing !== "new" ? (
        <EmptyState title={data.accounts.length ? t.ledger.emptyNoMatch : t.ledger.emptyNoAccounts} />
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
                      className={[
                        `ledger-col-${header.id}`,
                        header.id === "payment"
                          ? "ledger-payment"
                          : header.id === "deposit"
                            ? "ledger-deposit"
                            : header.id === "running-balance"
                              ? "ledger-running-balance"
                              : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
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
                            <ArrowLeftRight size={14} /> {child.notes || t.ledger.splitItem}
                          </td>
                          <td />
                          {!selected && <td />}
                          <td>{data.categories.find(({ id }) => id === child.categoryId)?.name ?? t.common.uncategorized}</td>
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
            {currentPage * pageSize + 1}–{Math.min(renderedRows.length, (currentPage + 1) * pageSize)} {t.common.of} {renderedRows.length}
          </span>
          <button className="button secondary" type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>
            {t.common.previous}
          </button>
          <button
            className="button secondary"
            type="button"
            disabled={(currentPage + 1) * pageSize >= renderedRows.length}
            onClick={() => setPage(currentPage + 1)}
          >
            {t.common.next}
          </button>
        </div>
      )}
    </section>
  );
}
