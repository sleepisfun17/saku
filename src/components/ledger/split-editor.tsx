"use client";

import { Plus, X } from "lucide-react";
import { formatMoney, formatMoneyInput, tryEvaluateMoneyExpression } from "@/domain/money";
import { useLocale } from "@/i18n/client";
import { fill } from "@/i18n";
import { buildCategoryGroups, Combobox } from "../combobox";
import type { LedgerData, SplitDraft } from "./types";

export function SplitEditor({ data, splits, onChange, remaining, colSpan, symbol, decimals }: {
  data: LedgerData;
  splits: SplitDraft[];
  onChange: (splits: SplitDraft[]) => void;
  remaining: number | null;
  colSpan: number;
  symbol: string;
  decimals: number;
}) {
  const { t } = useLocale();
  return (
    <tr className="inline-split-row">
      <td colSpan={colSpan}>
        <div className="inline-split-box">
          <div className="split-header">
            <strong>{t.ledger.splitBreakdown}</strong>
            {remaining !== null && (
              <span className={`pill ${remaining === 0 ? "status cleared" : "status partial"}`}>
                {t.ledger.remaining}: {formatMoney(remaining, symbol, decimals)}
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
                    onChange(splits.map((s) => (s.id === row.id ? { ...s, categoryId: val } : s)))
                  }
                />
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label={`${t.ledger.splitBadge} ${index + 1} ${t.ledger.payment}`}
                  placeholder={t.ledger.payment}
                  value={row.payment}
                  onChange={(event) =>
                    onChange(
                      splits.map((s) =>
                        s.id === row.id ? { ...s, payment: event.target.value, deposit: event.target.value ? "" : s.deposit } : s,
                      ),
                    )
                  }
                  onBlur={() => {
                    const val = tryEvaluateMoneyExpression(row.payment, decimals, symbol);
                    if (val !== null) {
                      onChange(
                        splits.map((s) =>
                          s.id === row.id ? { ...s, payment: formatMoneyInput(Math.abs(val), symbol, decimals) } : s,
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
                    onChange(
                      splits.map((s) =>
                        s.id === row.id ? { ...s, deposit: event.target.value, payment: event.target.value ? "" : s.payment } : s,
                      ),
                    )
                  }
                  onBlur={() => {
                    const val = tryEvaluateMoneyExpression(row.deposit, decimals, symbol);
                    if (val !== null) {
                      onChange(
                        splits.map((s) =>
                          s.id === row.id ? { ...s, deposit: formatMoneyInput(Math.abs(val), symbol, decimals) } : s,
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
                    onChange(splits.map((s) => (s.id === row.id ? { ...s, notes: event.target.value } : s)))
                  }
                />
                <button
                  className="icon-button"
                  type="button"
                  disabled={splits.length <= 2}
                  onClick={() => onChange(splits.filter((s) => s.id !== row.id))}
                  aria-label={fill(t.ui.removeSplit, { index: index + 1 })}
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
              onChange([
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
  );
}
