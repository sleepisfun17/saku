"use client";

import { useEffect, useRef } from "react";
import { Check, Plus, X } from "lucide-react";
import { formatMoney, formatMoneyInput, tryEvaluateMoneyExpression } from "@/domain/money";
import type { SplitLine } from "@/domain/splits";
import { fill } from "@/i18n";
import { useLocale } from "@/i18n/client";
import { buildCategoryGroups, Combobox } from "../combobox";
import type { LedgerData } from "./types";
import type { Splits } from "./use-splits";

export function SplitEditor({ splits, categories, categoryGroups, symbol, decimals, onCancel }: {
  splits: Splits;
  categories: LedgerData["categories"];
  categoryGroups: LedgerData["categoryGroups"];
  symbol: string;
  decimals: number;
  onCancel: () => void;
}) {
  const { t } = useLocale();
  const { lines, setLines, amounts, restIndex, message, focusLine } = splits;
  const focusRef = useRef<HTMLInputElement>(null);
  useEffect(() => { focusRef.current?.focus(); }, []);

  const change = (id: number, patch: Partial<SplitLine>) =>
    setLines((current) => current.map((line) => (line.id === id ? { ...line, ...patch } : line)));

  return (
    <div className="split-editor" role="group" aria-label={t.ledger.splitTransaction}>
      <div className="split-header">
        <strong>{t.ledger.splitTransaction}</strong>
        <span className={`pill status ${message ? "partial" : "cleared"}`} aria-live="polite">
          {!message && <Check size={13} />}
          {message ?? t.ledger.splitAddsUp}
        </span>
        <button className="button secondary split-cancel" type="button" onClick={onCancel}>{t.ledger.cancelSplit}</button>
      </div>
      {lines.map((line, index) => {
        const name = `${t.ledger.splitBadge} ${index + 1}`;
        const amount = amounts[index];
        const isRest = index === restIndex && amount !== null;
        const hint = isRest ? t.ledger.splitRest : amount !== null && amount < 0 ? t.ledger.splitTakenOff : null;
        const hintId = `split-hint-${line.id}`;
        return (
          <div className="split-line" key={line.id}>
            <Combobox
              inputRef={index === focusLine ? focusRef : undefined}
              value={line.categoryId}
              displayValue={categories.find((c) => c.id === line.categoryId)?.name ?? t.common.uncategorized}
              groups={buildCategoryGroups({
                categories,
                categoryGroups,
                selectedCategoryId: line.categoryId,
                allowSplit: false,
                labels: { options: t.ledger.optionsGroup, split: t.ledger.splitTransaction, uncategorized: t.common.uncategorized },
              })}
              ariaLabel={`${name} ${t.common.category}`}
              onSelect={(categoryId) => change(line.id, { categoryId })}
            />
            <div className="split-amount">
              <input
                type="text"
                // Phone number pads have no minus sign, which a refund line needs.
                inputMode="text"
                aria-label={`${name} ${t.common.amount}`}
                aria-describedby={hint ? hintId : undefined}
                placeholder={isRest ? formatMoney(amount, symbol, decimals).replace(symbol, "") : t.common.amount}
                value={line.amount}
                onChange={(event) => change(line.id, { amount: event.target.value })}
                onBlur={() => {
                  const value = tryEvaluateMoneyExpression(line.amount, decimals, symbol);
                  if (value !== null) change(line.id, { amount: formatMoneyInput(value, symbol, decimals) });
                }}
              />
              {hint && <small id={hintId}>{hint}</small>}
            </div>
            <input
              className="split-notes"
              type="text"
              aria-label={`${name} ${t.common.notes}`}
              placeholder={t.common.notes}
              value={line.notes}
              onChange={(event) => change(line.id, { notes: event.target.value })}
            />
            <button
              className="icon-button split-remove"
              type="button"
              disabled={lines.length <= 2}
              onClick={() => setLines(lines.filter(({ id }) => id !== line.id))}
              aria-label={fill(t.ui.removeSplit, { index: index + 1 })}
            >
              <X size={16} />
            </button>
          </div>
        );
      })}
      <button
        className="button secondary split-add"
        type="button"
        onClick={() => setLines([...lines, { id: Math.max(...lines.map(({ id }) => id)) + 1, categoryId: "", amount: "", notes: "" }])}
      >
        <Plus size={15} /> {t.ledger.addSplit}
      </button>
    </div>
  );
}
