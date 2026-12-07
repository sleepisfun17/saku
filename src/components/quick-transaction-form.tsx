"use client";

import { startTransition, useActionState, useEffect, useMemo, useState, type FormEvent } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { applyChange, type FormState } from "@/app/actions";
import type { AccountPickerGroup } from "@/db/accountSidebar";
import type { ledgerWorkspace } from "@/db/ledger";
import { formatMoney, sumMoney, tryEvaluateMoneyExpression } from "@/domain/money";
import { buildCategoryGroups, buildPayeeGroups, Combobox } from "./combobox";
import { accountSelectGroups, CustomSelect } from "./custom-select";
import { Field } from "./forms";

type LedgerData = ReturnType<typeof ledgerWorkspace>;
type Entry = LedgerData["entries"][number];

type SplitDraft = { id: number; categoryId: string; amount: string; notes: string };

export function QuickTransactionForm({
  accounts,
  accountGroups,
  payees,
  categories,
  categoryGroups,
  payeeRules,
  today,
  symbol,
  decimals,
  initialAccountId,
  entry,
  childrenEntries = [],
  linkedEntry,
  onSuccess,
  onCancel,
}: {
  accounts: LedgerData["accounts"];
  accountGroups: AccountPickerGroup[];
  payees: LedgerData["payees"];
  categories: LedgerData["categories"];
  categoryGroups: LedgerData["categoryGroups"];
  payeeRules: LedgerData["payeeRules"];
  today: string;
  symbol: string;
  decimals: number;
  initialAccountId?: string;
  entry?: Entry;
  childrenEntries?: Entry[];
  linkedEntry?: Entry;
  onSuccess?: () => void;
  onCancel?: () => void;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(applyChange, {});
  const [deleteState, deleteAction, deleting] = useActionState<FormState, FormData>(applyChange, {});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const protectedSplit = Boolean(linkedEntry?.parentTransactionId || childrenEntries.some(({ kind }) => kind === "transfer"));
  const isOpeningBalance = entry?.kind === "opening_balance";
  const isReconciled = entry?.status === "reconciled";

  const [kind, setKind] = useState<"expense" | "income" | "transfer">(() => {
    if (entry?.kind === "transfer") return "transfer";
    if (entry && entry.amount > 0) return "income";
    return "expense";
  });

  const [accountId, setAccountId] = useState(() => {
    if (entry) return entry.accountId;
    const open = accountGroups.flatMap((g) => g.accounts).filter((a) => !a.closed);
    return open.find((a) => a.id === initialAccountId)?.id ?? open[0]?.id ?? "";
  });

  const [transferDirection, setTransferDirection] = useState<"out" | "in">(() =>
    entry && entry.amount > 0 ? "in" : "out",
  );
  const [transferAccountId, setTransferAccountId] = useState(() => linkedEntry?.accountId ?? "");

  const storedPayee = payees.find((p) => p.id === entry?.payeeId);
  const [payeeName, setPayeeName] = useState(storedPayee?.name ?? "");
  const [categoryId, setCategoryId] = useState<string>(() => {
    if (childrenEntries.length > 0) return "__split__";
    if (entry?.kind === "transfer") {
      const fromAcc = accounts.find((a) => a.id === entry.accountId);
      const val = fromAcc?.onBudget ? entry.categoryId : linkedEntry?.categoryId;
      return val ?? "";
    }
    return entry?.categoryId ?? "";
  });
  const [categoryTouched, setCategoryTouched] = useState(Boolean(entry));

  const [amountText, setAmountText] = useState(() =>
    entry ? formatMoney(Math.abs(entry.amount), "", decimals, false) : "",
  );
  const [date, setDate] = useState(entry?.date ?? today);
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [cleared, setCleared] = useState(entry ? entry.status !== "uncleared" : false);

  const [splits, setSplits] = useState<SplitDraft[]>(() =>
    childrenEntries.length > 0
      ? childrenEntries.map((child, index) => ({
          id: index,
          categoryId: child.categoryId ?? "",
          amount: formatMoney(Math.abs(child.amount), "", decimals, false),
          notes: child.notes,
        }))
      : [
          { id: 0, categoryId: "", amount: "", notes: "" },
          { id: 1, categoryId: "", amount: "", notes: "" },
        ],
  );

  useEffect(() => {
    if (state.success || deleteState.success) onSuccess?.();
  }, [state.success, deleteState.success, onSuccess]);

  const selectedAccount = accounts.find((a) => a.id === accountId);
  const targetAccount = accounts.find((a) => a.id === transferAccountId);
  const transferNeedsCategory =
    kind === "transfer" && selectedAccount && targetAccount && selectedAccount.onBudget !== targetAccount.onBudget;

  const payeeGroups = useMemo(
    () =>
      buildPayeeGroups({
        accounts,
        payees,
        currentAccountId: accountId,
        linkedAccountId: linkedEntry?.accountId,
        includeTransfers: !isOpeningBalance && !entry?.kind?.includes("transfer"),
      }),
    [accounts, payees, accountId, linkedEntry?.accountId, isOpeningBalance, entry?.kind],
  );

  const categoryOptions = useMemo(
    () =>
      buildCategoryGroups({
        categories,
        categoryGroups,
        selectedCategoryId: categoryId === "__split__" ? null : categoryId,
        allowSplit: kind !== "transfer" && !isOpeningBalance,
      }),
    [categories, categoryGroups, categoryId, kind, isOpeningBalance],
  );

  const evaluatedTotal = tryEvaluateMoneyExpression(amountText, decimals);
  const signMultiplier = kind === "income" || (kind === "transfer" && transferDirection === "in") ? 1 : -1;

  const splitRemaining = useMemo(() => {
    if (categoryId !== "__split__" || evaluatedTotal === null) return null;
    const parts = splits.map((row) => tryEvaluateMoneyExpression(row.amount, decimals) ?? 0);
    return evaluatedTotal - sumMoney(parts);
  }, [categoryId, evaluatedTotal, splits, decimals]);

  const categoryDisplay =
    categoryId === "__split__"
      ? "Split transaction"
      : categories.find((c) => c.id === categoryId)?.name ?? "Uncategorized";

  const handlePayeeSelect = (value: string, label: string) => {
    if (value.startsWith("transfer:")) {
      const targetId = value.slice("transfer:".length);
      setKind("transfer");
      setTransferAccountId(targetId);
      setPayeeName("");
      if (categoryId === "__split__") setCategoryId("");
      return;
    }
    const name = value.startsWith("payee:") ? value.slice("payee:".length) : label;
    setPayeeName(name);
    if (!categoryTouched && kind !== "transfer") {
      const matched = payees.find((p) => !p.transferAccountId && p.name.toLowerCase() === name.toLowerCase());
      if (matched && payeeRules[matched.id]) {
        setCategoryId(payeeRules[matched.id]!);
      }
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || deleting) return;
    const formData = new FormData();
    formData.set("operation", "ledger");
    if (entry) formData.set("id", entry.id);
    formData.set("accountId", accountId);
    formData.set("date", date);
    formData.set("notes", notes);
    formData.set("status", isReconciled ? "reconciled" : cleared ? "cleared" : "uncleared");

    if (protectedSplit && entry) {
      formData.set("amount", formatMoney(entry.amount, "", decimals, false));
    } else {
      const parsed = tryEvaluateMoneyExpression(amountText, decimals);
      const signed = parsed !== null ? parsed * signMultiplier : null;
      formData.set("amount", signed !== null ? formatMoney(signed, "", decimals, false) : amountText);
    }

    if (kind === "transfer") {
      formData.set("transferAccountId", transferAccountId);
      formData.set("categoryId", transferNeedsCategory ? categoryId : "");
    } else {
      formData.set("payeeName", payeeName);
      if (categoryId === "__split__") {
        for (const row of splits) {
          const parsed = tryEvaluateMoneyExpression(row.amount, decimals);
          const signed = parsed !== null ? parsed * signMultiplier : null;
          formData.append("splitCategory", row.categoryId);
          formData.append("splitAmount", signed !== null ? formatMoney(signed, "", decimals, false) : row.amount);
          formData.append("splitNotes", row.notes);
        }
      } else {
        formData.set("categoryId", categoryId);
      }
    }

    startTransition(() => action(formData));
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

  const showExpressionHint =
    amountText.trim() !== "" && /[+\-*/()]/.test(amountText.trim()) && evaluatedTotal !== null;

  return (
    <form className="form-stack quick-tx-form" onSubmit={handleSubmit}>
      {protectedSplit ? (
        <p className="muted">Imported split-transfer links are preserved. You can edit notes or clearance below.</p>
      ) : (
        <>
          <div className="segmented-control" role="group" aria-label="Transaction type">
            {(["expense", "income", "transfer"] as const).map((option) => (
              <button
                key={option}
                type="button"
                className={kind === option ? "active" : ""}
                disabled={isOpeningBalance || (entry?.kind === "transfer" && option !== "transfer")}
                onClick={() => {
                  setKind(option);
                  if (option === "transfer" && categoryId === "__split__") setCategoryId("");
                }}
              >
                {option === "expense" ? "Expense" : option === "income" ? "Income" : "Transfer"}
              </button>
            ))}
          </div>

          <div className="form-grid">
            <Field
              label={kind === "transfer" ? (transferDirection === "out" ? "Amount out" : "Amount in") : "Amount"}
              hint={showExpressionHint ? `= ${formatMoney(evaluatedTotal, symbol, decimals)}` : undefined}
            >
              <input
                inputMode="decimal"
                placeholder="0"
                value={amountText}
                onChange={(event) => setAmountText(event.target.value)}
                onBlur={() => {
                  const val = tryEvaluateMoneyExpression(amountText, decimals);
                  if (val !== null) setAmountText(formatMoney(Math.abs(val), "", decimals, false));
                }}
                required
              />
            </Field>

            <Field label={kind === "transfer" && transferDirection === "in" ? "To account" : "Account"}>
              <CustomSelect
                ariaLabel="Account"
                value={accountId}
                groups={accountSelectGroups(accountGroups, ({ id, closed }) => !closed || entry?.accountId === id)}
                onChange={(nextAccountId) => {
                  setAccountId(nextAccountId);
                  if (nextAccountId === transferAccountId) setTransferAccountId("");
                }}
              />
            </Field>
          </div>

          {kind === "transfer" ? (
            <div className="form-grid">
              <Field label={transferDirection === "out" ? "To account" : "From account"}>
                <CustomSelect
                  ariaLabel={transferDirection === "out" ? "To account" : "From account"}
                  value={transferAccountId}
                  placeholder="Choose an account"
                  options={[{ value: "", label: "Choose an account" }]}
                  groups={accountSelectGroups(
                    accountGroups,
                    ({ id, closed }) => id !== accountId && (!closed || id === linkedEntry?.accountId),
                  )}
                  onChange={(next) => setTransferAccountId(next)}
                />
              </Field>
              <Field label="Direction">
                <CustomSelect
                  ariaLabel="Direction"
                  value={transferDirection}
                  options={[
                    { value: "out", label: "Send money out" },
                    { value: "in", label: "Receive money in" },
                  ]}
                  onChange={(next) => setTransferDirection(next as "out" | "in")}
                />
              </Field>
              {transferNeedsCategory && (
                <Field label="Category (off-budget transfer)">
                  <Combobox
                    value={categoryId}
                    displayValue={categoryDisplay}
                    groups={categoryOptions}
                    ariaLabel="Transfer category"
                    onSelect={(val) => setCategoryId(val)}
                  />
                </Field>
              )}
            </div>
          ) : (
            <div className="form-grid">
              <Field label="Payee">
                <Combobox
                  value={payeeName ? `payee:${payeeName}` : ""}
                  displayValue={payeeName}
                  groups={payeeGroups}
                  allowCreate
                  placeholder="Type or choose payee"
                  ariaLabel="Payee"
                  onSelect={handlePayeeSelect}
                />
              </Field>
              <Field label="Category">
                <Combobox
                  value={categoryId}
                  displayValue={categoryDisplay}
                  groups={categoryOptions}
                  ariaLabel="Category"
                  disabled={isOpeningBalance}
                  onSelect={(val) => {
                    setCategoryTouched(true);
                    setCategoryId(val);
                  }}
                />
              </Field>
            </div>
          )}

          {kind !== "transfer" && categoryId === "__split__" && (
            <div className="split-fields">
              <div className="split-header">
                <strong>Split items</strong>
                {splitRemaining !== null && (
                  <span className={`pill ${splitRemaining === 0 ? "status cleared" : "status partial"}`}>
                    Remaining: {formatMoney(splitRemaining, symbol, decimals)}
                  </span>
                )}
              </div>
              {splits.map((row, index) => {
                const rowLabel = categories.find((c) => c.id === row.categoryId)?.name ?? "Uncategorized";
                return (
                  <div className="split-row" key={row.id}>
                    <Field label={`Split ${index + 1}`}>
                      <Combobox
                        value={row.categoryId}
                        displayValue={rowLabel}
                        groups={buildCategoryGroups({
                          categories,
                          categoryGroups,
                          selectedCategoryId: row.categoryId,
                          allowSplit: false,
                        })}
                        ariaLabel={`Split ${index + 1} category`}
                        onSelect={(val) =>
                          setSplits(splits.map((s) => (s.id === row.id ? { ...s, categoryId: val } : s)))
                        }
                      />
                    </Field>
                    <Field label="Amount">
                      <input
                        inputMode="decimal"
                        value={row.amount}
                        onChange={(event) =>
                          setSplits(splits.map((s) => (s.id === row.id ? { ...s, amount: event.target.value } : s)))
                        }
                        onBlur={() => {
                          const val = tryEvaluateMoneyExpression(row.amount, decimals);
                          if (val !== null) {
                            setSplits(
                              splits.map((s) =>
                                s.id === row.id ? { ...s, amount: formatMoney(Math.abs(val), "", decimals, false) } : s,
                              ),
                            );
                          }
                        }}
                        required
                      />
                    </Field>
                    <Field label="Notes">
                      <input
                        value={row.notes}
                        onChange={(event) =>
                          setSplits(splits.map((s) => (s.id === row.id ? { ...s, notes: event.target.value } : s)))
                        }
                      />
                    </Field>
                    <button
                      className="icon-button"
                      type="button"
                      disabled={splits.length <= 2}
                      onClick={() => setSplits(splits.filter((s) => s.id !== row.id))}
                      aria-label={`Remove split ${index + 1}`}
                    >
                      <X size={17} />
                    </button>
                  </div>
                );
              })}
              <button
                className="button secondary"
                type="button"
                onClick={() => setSplits([...splits, { id: Math.max(...splits.map((s) => s.id)) + 1, categoryId: "", amount: "", notes: "" }])}
              >
                <Plus size={15} /> Add split
              </button>
            </div>
          )}
        </>
      )}

      <div className="form-grid">
        {!protectedSplit && (
          <Field label="Date">
            <input type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
          </Field>
        )}
        <Field label="Notes">
          <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional memo" />
        </Field>
      </div>

      {isReconciled ? (
        <p className="muted">Status: Reconciled (locked)</p>
      ) : (
        <label className="checkbox-label">
          <input type="checkbox" checked={cleared} onChange={(event) => setCleared(event.target.checked)} />
          Mark as cleared
        </label>
      )}

      {(state.error || deleteState.error) && (
        <p className="form-error" role="alert">
          {state.error ?? deleteState.error}
        </p>
      )}

      <div className="form-footer quick-tx-footer">
        {entry && !isReconciled && entry.kind !== "utang" && !protectedSplit && (
          <button
            type="button"
            className="button secondary danger-text"
            disabled={pending || deleting}
            onClick={handleDelete}
          >
            <Trash2 size={15} />
            {confirmDelete ? "Confirm delete?" : "Delete"}
          </button>
        )}
        <div className="quick-tx-actions">
          {onCancel && (
            <button type="button" className="button secondary" onClick={onCancel}>
              Cancel
            </button>
          )}
          <button className="button primary" type="submit" disabled={pending || deleting}>
            {pending ? "Saving…" : entry ? "Save" : "Add transaction"}
          </button>
        </div>
      </div>
    </form>
  );
}
