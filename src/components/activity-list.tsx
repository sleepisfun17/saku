"use client";

import { Pencil } from "lucide-react";
import { useState, type MouseEvent } from "react";
import type { AccountPickerGroup } from "@/db/accountSidebar";
import { formatMoney } from "@/domain/money";
import { useLocale } from "@/i18n/client";
import { Modal } from "./forms";
import type { Entry, LedgerData } from "./ledger/types";
import { EmptyState } from "./page";
import { QuickTransactionForm } from "./quick-transaction-form";

export type ActivityRow = {
  id: string; date: string; payeeName: string; notes: string; accountName: string; categoryName: string; amount: number;
  parentTransactionId: string | null;
};

/** The transactions behind a budget amount. Each opens for editing, and a part of a split opens the whole transaction. */
export function ActivityList({ rows, data, accountGroups, today, symbol, decimals }: {
  rows: ActivityRow[]; data: LedgerData; accountGroups: AccountPickerGroup[]; today: string; symbol: string; decimals: number;
}) {
  const { t, formatDate } = useLocale();
  // Keeps what the form was opened with, because saving can take the transaction out of this list.
  const [editing, setEditing] = useState<{ entry: Entry; parts: Entry[]; linked?: Entry } | null>(null);
  const close = () => setEditing(null);
  const open = (row: ActivityRow) => {
    const entry = data.entries.find(({ id }) => id === (row.parentTransactionId ?? row.id));
    if (!entry) return;
    setEditing({ entry, parts: data.entries.filter(({ parentTransactionId }) => parentTransactionId === entry.id),
      linked: data.entries.find(({ id }) => id === entry.transferTransactionId) });
  };
  const onRowClick = (row: ActivityRow, event: MouseEvent<HTMLElement>) => {
    // The button opens it too. Selecting text to copy doesn't.
    if ((event.target as Element).closest("button") || window.getSelection()?.toString()) return;
    open(row);
  };

  return <>
    {rows.length ? <div className="table-scroll" role="region" aria-label={t.nav.transactions} tabIndex={0}>
      <table className="activity-table">
        <thead><tr><th scope="col">{t.common.date}</th><th scope="col">{t.common.payee}</th><th scope="col">{t.common.account}</th>
          <th scope="col">{t.common.category}</th><th scope="col">{t.common.amount}</th><th><span className="sr-only">{t.common.edit}</span></th></tr></thead>
        <tbody>{rows.map((row) => {
          const { id, date, payeeName, notes, accountName, categoryName, amount, parentTransactionId } = row;
          return <tr key={id} onClick={(event) => onRowClick(row, event)}>
            <td><time dateTime={date}>{formatDate(date)}</time></td>
            <td>{payeeName || "—"}{(notes || parentTransactionId) && <small className="activity-note muted">
              {parentTransactionId ? `${t.ledger.splitItem}${notes ? ` · ${notes}` : ""}` : notes}</small>}</td>
            <td>{accountName}</td><td>{categoryName}</td>
            <td className={`number ${amount > 0 ? "color-positive" : ""}`}>{formatMoney(amount, symbol, decimals)}</td>
            <td><button type="button" className="icon-button activity-edit" title={t.common.edit} onClick={() => open(row)}
              aria-label={`${t.common.edit} ${payeeName || notes} ${formatDate(date)}`}><Pencil size={15} aria-hidden="true" /></button></td>
          </tr>;
        })}</tbody>
      </table>
    </div> : <EmptyState title={t.budget.activityEmpty} />}
    {editing && <Modal title={t.ledger.editTransactionTitle} onClose={close}>
      <QuickTransactionForm {...{ accountGroups, today, symbol, decimals }} accounts={data.accounts} payees={data.payees} categories={data.categories}
        categoryGroups={data.categoryGroups} payeeRules={data.payeeRules} entry={editing.entry} childrenEntries={editing.parts} linkedEntry={editing.linked}
        onSuccess={close} onCancel={close} />
    </Modal>}
  </>;
}
