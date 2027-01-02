"use client";

import { startTransition, useEffect, useMemo, useState, type FormEvent } from "react";
import { Check, Loader2, Split, Trash2 } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { EASE_OUT, SPRING_CONTROL } from "./motion";
import type { AccountPickerGroup } from "@/db/accountSidebar";
import { formatMoney, formatMoneyInput, tryEvaluateMoneyMagnitude } from "@/domain/money";
import { useLocale } from "@/i18n/client";
import { buildCategoryGroups, buildPayeeGroups, Combobox } from "./combobox";
import { accountSelectGroups, CustomSelect } from "./custom-select";
import { Field } from "./forms";
import { DateField } from "./date-field";
import { NotesInput } from "./notes-input";
import { ShortfallNote, useShortfall } from "./shortfall-note";
import { SimilarEntriesNote, useSimilarEntries } from "./similar-entries";
import { SplitEditor } from "./ledger/split-editor";
import type { Entry, LedgerData } from "./ledger/types";
import { useSplits } from "./ledger/use-splits";
import { useApplyChange } from "./use-apply-change";
import { useConfirm } from "./use-confirm";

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
  focusAmount = false,
  entry,
  copyOf,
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
  /** Start in the amount field when the form opens in a dialog. */
  focusAmount?: boolean;
  entry?: Entry;
  /** Starts a new transaction with the same details. */
  copyOf?: Entry;
  childrenEntries?: Entry[];
  linkedEntry?: Entry;
  onSuccess?: () => void;
  onCancel?: () => void;
}) {
  const { t } = useLocale();
  const [state, action, pending] = useApplyChange();
  const [deleteState, deleteAction, deleting] = useApplyChange();
  const { confirming: confirmDelete, confirm } = useConfirm();

  const source = entry ?? copyOf;
  const protectedSplit = Boolean(linkedEntry?.parentTransactionId || childrenEntries.some(({ kind }) => kind === "transfer"));
  const isOpeningBalance = entry?.kind === "opening_balance";
  const isReconciled = entry?.status === "reconciled";

  const [kind, setKind] = useState<"expense" | "income" | "transfer">(() => {
    if (source?.kind === "transfer") return "transfer";
    if (source && source.amount > 0) return "income";
    return "expense";
  });

  const [accountId, setAccountId] = useState(() => {
    if (entry) return entry.accountId;
    const open = accountGroups.flatMap((g) => g.accounts).filter((a) => !a.closed);
    return open.find((a) => a.id === (copyOf?.accountId ?? initialAccountId))?.id ?? open[0]?.id ?? "";
  });

  const [transferDirection, setTransferDirection] = useState<"out" | "in">(() =>
    source && source.amount > 0 ? "in" : "out",
  );
  const [transferAccountId, setTransferAccountId] = useState(() => linkedEntry?.accountId ?? "");

  const storedPayee = payees.find((p) => p.id === source?.payeeId);
  const [payeeName, setPayeeName] = useState(storedPayee?.name ?? "");
  const [categoryId, setCategoryId] = useState<string>(() => {
    if (childrenEntries.length > 0) return "__split__";
    if (source?.kind === "transfer") {
      const fromAcc = accounts.find((a) => a.id === source.accountId);
      const val = fromAcc?.onBudget ? source.categoryId : linkedEntry?.categoryId;
      return val ?? "";
    }
    return source?.categoryId ?? "";
  });
  const [categoryTouched, setCategoryTouched] = useState(Boolean(source));

  const [amountText, setAmountText] = useState(() =>
    source ? formatMoneyInput(Math.abs(source.amount), symbol, decimals) : "",
  );
  const [date, setDate] = useState(entry?.date ?? today);
  const [notes, setNotes] = useState(source?.notes ?? "");
  // Decided once, so the field doesn't jump while typing.
  const [longNote] = useState(notes.length > 24);
  const [cleared, setCleared] = useState(entry ? entry.status !== "uncleared" : false);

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
        labels: {
          transfers: t.ledger.transfersGroup,
          payees: t.ledger.payeesGroup,
          transferPrefix: t.ledger.transferPrefix,
        },
      }),
    [accounts, payees, accountId, linkedEntry?.accountId, isOpeningBalance, entry?.kind, t],
  );

  const categoryOptions = useMemo(
    () =>
      buildCategoryGroups({
        categories,
        categoryGroups,
        selectedCategoryId: categoryId === "__split__" ? null : categoryId,
        allowSplit: kind !== "transfer" && !isOpeningBalance,
        labels: {
          options: t.ledger.optionsGroup,
          split: t.ledger.splitTransaction,
          uncategorized: t.common.uncategorized,
        },
      }),
    [categories, categoryGroups, categoryId, kind, isOpeningBalance, t],
  );

  const evaluatedTotal = tryEvaluateMoneyMagnitude(amountText, decimals, symbol);
  const signMultiplier = kind === "income" || (kind === "transfer" && transferDirection === "in") ? 1 : -1;

  // A copy repeats something on purpose.
  const similar = useSimilarEntries({ accountId, date, amount: !source && kind !== "transfer" && evaluatedTotal ? evaluatedTotal * signMultiplier : null });
  const shortfall = useShortfall({ accounts, accountId, date, entry,
    amount: kind === "expense" && !isOpeningBalance && evaluatedTotal ? -evaluatedTotal : null });
  const splits = useSplits({ entry: source, storedLines: childrenEntries, total: evaluatedTotal, symbol, decimals });
  const isSplit = kind !== "transfer" && categoryId === "__split__";
  const chooseCategory = (next: string) => {
    if (next === "__split__") splits.start(categoryId);
    setCategoryTouched(true);
    setCategoryId(next);
  };

  const categoryDisplay =
    categoryId === "__split__"
      ? t.ledger.splitTransaction
      : categories.find((c) => c.id === categoryId)?.name ?? t.common.uncategorized;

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
      formData.set("amount", formatMoneyInput(entry.amount, symbol, decimals));
    } else {
      const parsed = tryEvaluateMoneyMagnitude(amountText, decimals, symbol);
      const signed = parsed !== null ? parsed * signMultiplier : null;
      formData.set("amount", signed !== null ? formatMoneyInput(signed, symbol, decimals) : amountText);
    }

    if (kind === "transfer") {
      formData.set("transferAccountId", transferAccountId);
      formData.set("categoryId", transferNeedsCategory ? categoryId : "");
    } else {
      formData.set("payeeName", payeeName);
      if (categoryId === "__split__") {
        if (!protectedSplit && !splits.appendTo(formData, signMultiplier)) return;
      } else {
        formData.set("categoryId", categoryId);
      }
    }

    startTransition(() => action(formData));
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

  const showExpressionHint =
    amountText.trim() !== "" && /[+\-*/()]/.test(amountText.trim()) && evaluatedTotal !== null;

  return (
    <form className="form-stack quick-tx-form" onSubmit={handleSubmit}>
      {protectedSplit ? (
        <p className="muted">{t.ledger.protectedSplitNote}</p>
      ) : (
        <>
          <div className="segmented-control" role="group" aria-label={t.forecast.typeLabel}>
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
                {kind === option && <m.span layoutId="quick-tx-type" className="segmented-pill" transition={SPRING_CONTROL} aria-hidden="true" />}
                <span>{option === "expense" ? t.ledger.expenseType : option === "income" ? t.ledger.incomeType : t.ledger.transferType}</span>
              </button>
            ))}
          </div>

          <div className="form-grid">
            <Field
              label={kind === "transfer" ? (transferDirection === "out" ? t.ledger.amountOut : t.ledger.amountIn) : t.common.amount}
              hint={showExpressionHint ? `= ${formatMoney(evaluatedTotal, symbol, decimals)}` : undefined}
            >
              <input
                // React's autoFocus never reaches the DOM, and showModal() only honours the attribute.
                ref={focusAmount ? (node) => node?.setAttribute("autofocus", "") : undefined}
                inputMode={decimals === 0 ? "numeric" : "decimal"}
                placeholder="0"
                value={amountText}
                onChange={(event) => setAmountText(event.target.value)}
                onBlur={() => {
                  const val = tryEvaluateMoneyMagnitude(amountText, decimals, symbol);
                  if (val !== null) setAmountText(formatMoneyInput(val, symbol, decimals));
                }}
                required
              />
            </Field>

            <Field label={kind === "transfer" && transferDirection === "in" ? t.ledger.toAccount : t.common.account}>
              <CustomSelect
                ariaLabel={t.common.account}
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
              <Field label={transferDirection === "out" ? t.ledger.toAccount : t.ledger.fromAccount}>
                <CustomSelect
                  ariaLabel={transferDirection === "out" ? t.ledger.toAccount : t.ledger.fromAccount}
                  value={transferAccountId}
                  placeholder={t.common.chooseAccount}
                  options={[{ value: "", label: t.common.chooseAccount }]}
                  groups={accountSelectGroups(
                    accountGroups,
                    ({ id, closed }) => id !== accountId && (!closed || id === linkedEntry?.accountId),
                  )}
                  onChange={(next) => setTransferAccountId(next)}
                />
              </Field>
              <Field label={t.ledger.direction}>
                <CustomSelect
                  ariaLabel={t.ledger.direction}
                  value={transferDirection}
                  options={[
                    { value: "out", label: t.ledger.sendOut },
                    { value: "in", label: t.ledger.receiveIn },
                  ]}
                  onChange={(next) => setTransferDirection(next as "out" | "in")}
                />
              </Field>
              {transferNeedsCategory && (
                <Field label={t.ledger.offBudgetTransferCategory}>
                  <Combobox
                    value={categoryId}
                    displayValue={categoryDisplay}
                    groups={categoryOptions}
                    ariaLabel={t.common.category}
                    onSelect={(val) => setCategoryId(val)}
                  />
                </Field>
              )}
            </div>
          ) : (
            <div className="form-grid">
              <Field label={t.common.payee}>
                <Combobox
                  value={payeeName ? `payee:${payeeName}` : ""}
                  displayValue={payeeName}
                  groups={payeeGroups}
                  allowCreate
                  placeholder={t.ledger.payeePlaceholder}
                  ariaLabel={t.common.payee}
                  onSelect={handlePayeeSelect}
                />
              </Field>
              {!isSplit && (
                <div className="category-split">
                  <Field label={t.common.category}>
                    <Combobox
                      value={categoryId}
                      displayValue={categoryDisplay}
                      groups={categoryOptions}
                      ariaLabel={t.common.category}
                      disabled={isOpeningBalance}
                      onSelect={chooseCategory}
                    />
                  </Field>
                  {!isOpeningBalance && (
                    <button type="button" className="button secondary split-start" title={t.ledger.splitHint} onClick={() => chooseCategory("__split__")}>
                      <Split size={14} /> {t.ledger.splitAction}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {isSplit && (
            <SplitEditor
              splits={splits}
              categories={categories}
              categoryGroups={categoryGroups}
              symbol={symbol}
              decimals={decimals}
              onCancel={() => setCategoryId(splits.lines[0]!.categoryId)}
            />
          )}
        </>
      )}

      <div className="form-grid">
        {!protectedSplit && (
          <Field label={t.common.date}>
            <DateField value={date} onChange={setDate} required />
          </Field>
        )}
        <div className={longNote ? "full-row" : undefined}>
          <Field label={t.common.notes}>
            <NotesInput value={notes} onChange={setNotes} placeholder={t.ledger.notesPlaceholder} />
          </Field>
        </div>
      </div>

      {isReconciled ? (
        <p className="muted">{t.ledger.reconciledLocked}</p>
      ) : (
        <label className="checkbox-label">
          <input type="checkbox" checked={cleared} onChange={(event) => setCleared(event.target.checked)} />
          {t.ledger.markCleared}
        </label>
      )}

      <ShortfallNote shortfall={shortfall} symbol={symbol} decimals={decimals} />
      <SimilarEntriesNote entries={similar} />

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      <div className="form-footer quick-tx-footer">
        {entry && !isReconciled && entry.kind !== "utang" && !protectedSplit && (
          <button
            type="button"
            className={`button ${confirmDelete ? "danger" : "secondary danger-text"}`}
            disabled={pending || deleting}
            onClick={handleDelete}
          >
            <Trash2 size={15} />
            {confirmDelete ? t.common.confirmDelete : t.common.delete}
          </button>
        )}
        <div className="quick-tx-actions">
          {onCancel && (
            <button type="button" className="button secondary" onClick={onCancel}>
              {t.common.cancel}
            </button>
          )}
          <button className="button primary morph-button" type="submit" disabled={pending || deleting}>
            <AnimatePresence mode="popLayout" initial={false}>
              <m.span
                key={pending ? "loading" : state.success ? "success" : "idle"}
                className="morph-button-inner"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.14, ease: EASE_OUT }}
              >
                {pending ? <><Loader2 size={15} className="spin" aria-hidden="true" /> {t.common.saving}</>
                  : state.success ? <><Check size={15} aria-hidden="true" /> {t.common.saved}</>
                  : entry ? t.common.save : t.nav.addTransaction}
              </m.span>
            </AnimatePresence>
          </button>
        </div>
      </div>
    </form>
  );
}
