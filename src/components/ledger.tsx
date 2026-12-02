"use client";

import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import { ArrowDownUp, ArrowLeftRight, Check, ChevronDown, ListFilter, Plus, Search, X } from "lucide-react";
import { flexRender, getCoreRowModel, getFilteredRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState } from "@tanstack/react-table";
import type { ledgerWorkspace } from "@/db/ledger";
import type { AccountPickerGroup } from "@/db/accountSidebar";
import { runningLedgerBalance } from "@/domain/ledgerBalance";
import { formatMoney } from "@/domain/money";
import { ActionForm, Field } from "./forms";
import { dayLabel, EmptyState } from "./page";
import { ReconcileAccount } from "./reconcile-account";
import { AccountOptions } from "./account-options";

type LedgerData = ReturnType<typeof ledgerWorkspace>;
type Entry = LedgerData["entries"][number];
type LedgerRow = Entry & { accountName: string; payeeName: string; categoryName: string };
const statuses = { uncleared: "Uncleared", cleared: "Cleared", reconciled: "Reconciled" };

function EntryEditor({ data, accountGroups, entry, accountId, today, decimals, close }: {
  data: LedgerData; accountGroups: AccountPickerGroup[]; entry?: Entry; accountId?: string; today: string; decimals: number; close: () => void;
}) {
  const children = data.entries.filter(({ parentTransactionId }) => parentTransactionId === entry?.id);
  const linked = entry?.transferTransactionId ? data.entries.find(({ id }) => id === entry.transferTransactionId) : undefined;
  const storedPayee = data.payees.find(({ id }) => id === entry?.payeeId);
  const protectedSplit = Boolean(linked?.parentTransactionId || children.some(({ kind }) => kind === "transfer"));
  const [mode, setMode] = useState(entry?.kind === "transfer" ? "transfer" : children.length ? "split" : "regular");
  const [splits, setSplits] = useState(children.length ? children.map((child, index) => ({ id: index, child })) : [{ id: 0 }, { id: 1 }] as { id: number; child?: Entry }[]);
  const [selectedAccount, setSelectedAccount] = useState(() => {
    if (entry) return entry.accountId;
    const open = accountGroups.flatMap(({ accounts }) => accounts).filter(({ closed }) => !closed);
    return open.find(({ id }) => id === accountId)?.id ?? open[0]?.id ?? "";
  });
  const transferCategory = data.accounts.find(({ id }) => id === entry?.accountId)?.onBudget ? entry?.categoryId : linked?.categoryId;
  const amountText = (value?: number) => value === undefined ? "" : formatMoney(value, "", decimals, false);
  const categoryOptions = data.categories.map(({ id, name }) => <option value={id} key={id}>{name}</option>);
  return <div className="entry-editor">
    <div className="entry-heading"><h3>{entry ? "Edit transaction" : "New transaction"}</h3><button type="button" className="icon-button" aria-label="Close editor" onClick={close}><X size={19} /></button></div>
    <ActionForm operation="ledger" onSuccess={close} label={entry ? "Save transaction" : "Add transaction"}>
      {entry && <input type="hidden" name="id" value={entry.id} />}
      {protectedSplit ? <>
        <p className="muted">The split and transfer links are preserved. Edit the notes or clearance below.</p>
        <input type="hidden" name="accountId" value={entry?.accountId} /><input type="hidden" name="date" value={entry?.date} />
        <input type="hidden" name="amount" value={amountText(entry?.amount)} />
      </> : <>
        <div className="form-grid ledger-entry-fields">
          <Field label="Date"><input name="date" type="date" defaultValue={entry?.date ?? today} required /></Field>
          <Field label="Account"><select name="accountId" value={selectedAccount} required onChange={(event) => setSelectedAccount(event.target.value)}>
            <AccountOptions groups={accountGroups} include={({ id, closed }) => !closed || entry?.accountId === id} />
          </select></Field>
          <Field label="Type"><select value={mode} onChange={(event) => setMode(event.target.value)} disabled={entry?.kind === "transfer" || entry?.kind === "opening_balance"}>
            <option value="regular">Regular</option><option value="split">Split</option><option value="transfer">Transfer</option>
          </select></Field>
          <Field label="Amount" hint="Use a minus sign for money out."><input name="amount" inputMode="decimal" defaultValue={amountText(entry?.amount)} required /></Field>
        </div>
        {mode === "transfer" ? <div className="form-grid">
          <Field label="Other account"><select name="transferAccountId" defaultValue={linked?.accountId ?? storedPayee?.transferAccountId ?? ""} required>
            <option value="">Choose an account</option>
            <AccountOptions groups={accountGroups} include={({ id, closed }) => id !== selectedAccount && (!closed || id === linked?.accountId)} />
          </select></Field>
          <Field label="Category for an off-budget transfer"><select name="categoryId" defaultValue={transferCategory ?? ""}>
            <option value="">Uncategorized</option>{categoryOptions}</select></Field>
        </div> : <div className="form-grid">
          <Field label="Payee"><input name="payeeName" list="ledger-payees" defaultValue={storedPayee?.name ?? ""} />
            <datalist id="ledger-payees">{data.payees.filter(({ transferAccountId }) => !transferAccountId).map(({ id, name }) => <option key={id} value={name} />)}</datalist>
          </Field>
          {mode === "regular" && <Field label="Category"><select name="categoryId" defaultValue={entry ? entry.categoryId ?? "" : "auto"}>
            <option value="auto">Use payee rule</option><option value="">Uncategorized</option>{categoryOptions}</select></Field>}
        </div>}
        {mode === "split" && <div className="split-fields">
          {splits.map(({ id, child }, index) => <div className="split-row" key={id}>
            <Field label={`Split ${index + 1} category`}><select name="splitCategory" defaultValue={child?.categoryId ?? ""}>
              <option value="">Uncategorized</option>{categoryOptions}</select></Field>
            <Field label="Amount"><input name="splitAmount" inputMode="decimal" defaultValue={amountText(child?.amount)} required /></Field>
            <Field label="Notes"><input name="splitNotes" defaultValue={child?.notes ?? ""} /></Field>
            <button className="icon-button" type="button" disabled={splits.length <= 2} onClick={() => setSplits(splits.filter((row) => row.id !== id))}
              aria-label={`Remove split ${index + 1}`}><X size={17} /></button>
          </div>)}
          <button className="button secondary" type="button" onClick={() => setSplits([...splits, { id: Math.max(...splits.map(({ id }) => id)) + 1 }])}><Plus size={15} /> Add split</button>
        </div>}
      </>}
      <div className="form-grid">
        <Field label="Notes"><input name="notes" defaultValue={entry?.notes ?? ""} /></Field>
        <Field label="Status"><select name="status" defaultValue={entry?.status ?? "uncleared"}>
          {Object.entries(statuses).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select>
        </Field>
      </div>
    </ActionForm>
  </div>;
}

export function Ledger({ data, accountGroups, initialAccount, today, symbol, decimals, reconciledDates }: {
  data: LedgerData; accountGroups: AccountPickerGroup[]; initialAccount?: string; today: string; symbol: string; decimals: number;
  reconciledDates: Record<string, string | null>;
}) {
  const [accountId, setAccountId] = useState(initialAccount ?? "");
  const [status, setStatus] = useState("");
  const [filter, setFilter] = useState("");
  const [sorting, setSorting] = useState<SortingState>([{ id: "date", desc: true }]);
  const [editing, setEditing] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const selected = data.accounts.find(({ id }) => id === accountId);
  const accountRows = useMemo(() => {
    const accounts = new Map(data.accounts.map(({ id, name }) => [id, name]));
    const categories = new Map(data.categories.map(({ id, name }) => [id, name]));
    const payees = new Map(data.payees.map(({ id, name }) => [id, name]));
    const byId = new Map(data.entries.map((entry) => [entry.id, entry]));
    return data.entries.filter((row) => !row.parentTransactionId && (!accountId || row.accountId === accountId))
      .map((row): LedgerRow => {
        const counterpart = row.transferTransactionId && byId.get(row.transferTransactionId);
        return { ...row, accountName: accounts.get(row.accountId) ?? "", payeeName: (row.payeeId && payees.get(row.payeeId))
          || (counterpart && `Transfer · ${accounts.get(counterpart.accountId) ?? ""}`) || (row.kind === "utang" && "Utang") || (row.kind === "opening_balance" && "Opening balance") || "",
        categoryName: row.isSplitParent ? "Split" : (row.categoryId && categories.get(row.categoryId)) || (row.kind === "utang" ? "Loan activity" : "") };
      });
  }, [data, accountId]);
  const rows = useMemo(() => status ? accountRows.filter((row) => row.status === status) : accountRows, [accountRows, status]);
  const running = useMemo(() => selected ? runningLedgerBalance(accountRows, today) : null, [accountRows, today, selected]);
  const lastReconciled = selected ? reconciledDates[selected.id] : null;
  const columns = useMemo<ColumnDef<LedgerRow>[]>(() => [
    { accessorKey: "date", header: "Date", sortingFn: (left, right) => left.original.date.localeCompare(right.original.date) || left.original.id.localeCompare(right.original.id),
      cell: ({ row }) => <><time dateTime={row.original.date}>{row.original.date}</time>
        {row.original.date >= today && <small className="ledger-date-hint">{row.original.date === today ? "Today" : "Upcoming"}</small>}</> },
    { accessorKey: "payeeName", header: "Payee", cell: ({ row }) => <><strong>{row.original.payeeName || "—"}</strong>
      {row.original.notes && <small className="ledger-note">{row.original.notes}</small>}</> },
    ...(!selected ? [{ accessorKey: "accountName", header: "Account" } satisfies ColumnDef<LedgerRow>] : []),
    { accessorKey: "categoryName", header: "Category", cell: ({ row }) => row.original.isSplitParent
      ? <button className="button subtle split-toggle" type="button" onClick={() => setExpanded(expanded === row.original.id ? null : row.original.id)}
        aria-expanded={expanded === row.original.id}><ChevronDown size={15} /> Split</button> : (row.original.categoryName || "—") },
    { accessorKey: "amount", header: "Amount", cell: ({ row }) => <span className={`number ${row.original.amount > 0 ? "color-positive" : ""}`}>{formatMoney(row.original.amount, symbol, decimals)}</span> },
    ...(running ? [{ id: "running-balance", header: "Running balance", enableSorting: false, cell: ({ row }) =>
      <span className="number">{formatMoney(running.byTransaction.get(row.original.id)!, symbol, decimals)}</span> } satisfies ColumnDef<LedgerRow>] : []),
    { accessorKey: "status", header: "Status", cell: ({ row }) => <span className={`pill status ${row.original.status}`}>
      {row.original.status !== "uncleared" && <Check size={13} />}{statuses[row.original.status]}</span> },
    { id: "edit", header: "", cell: ({ row }) => row.original.kind === "utang" ? null :
      <button className="icon-button ledger-edit" type="button" onClick={() => setEditing(editing === row.original.id ? null : row.original.id)}
        aria-label={`Edit ${row.original.payeeName || "transaction"} on ${row.original.date}`}>Edit</button> },
  ], [decimals, editing, expanded, running, selected, symbol, today]);
  const table = useReactTable({ data: rows, columns, state: { sorting, globalFilter: filter },
    onSortingChange: setSorting, getCoreRowModel: getCoreRowModel(), getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(), globalFilterFn: (row, _key, value: string) => {
      const entry = row.original;
      return [entry.date, entry.payeeName, entry.accountName, entry.categoryName, entry.notes, formatMoney(entry.amount, symbol, decimals)].join(" ")
        .toLowerCase().includes(value.toLowerCase().trim());
    }, getRowId: (row) => row.id });
  const renderedRows = table.getRowModel().rows;
  const [page, setPage] = useState(0);
  const pageSize = 35;
  const currentPage = Math.min(page, Math.max(0, Math.ceil(renderedRows.length / pageSize) - 1));

  return <section className="panel">
    <header className="panel-header"><div><h2>{selected?.name ?? "All accounts"}</h2>
      {selected && running ? <><p><strong className="number">{formatMoney(running.todayBalance, symbol, decimals)}</strong> today
        {selected.balance !== running.todayBalance && <> · <span className="number">{formatMoney(selected.balance, symbol, decimals)}</span> including upcoming entries</>}</p>
        {lastReconciled && <p>Last reconciled through {dayLabel(lastReconciled, true)}</p>}</> : <p>Search or sort your account activity.</p>}</div>
      <div className="header-actions"><Link className="button secondary" href={selected && !selected.closed ? `/ledger/import?account=${encodeURIComponent(selected.id)}` : "/ledger/import"}>Import statement</Link>
      <Link className="button secondary" href={selected && !selected.closed ? `/forecast?account=${encodeURIComponent(selected.id)}` : "/forecast"}>Account forecast</Link>
      {selected && <ReconcileAccount key={selected.id} accountId={selected.id} accountName={selected.name} today={today} symbol={symbol} decimals={decimals}
        entries={accountRows.map((entry) => ({ ...entry, label: entry.payeeName || entry.notes || "Transaction" }))} />}
      <button type="button" className="button primary" disabled={!data.accounts.some(({ closed }) => !closed)} onClick={() => setEditing(editing === "new" ? null : "new")}><Plus size={17} /> Transaction</button>
      </div></header>
    {editing === "new" && <EntryEditor {...{ data, accountGroups, today, decimals }} accountId={accountId || undefined} close={() => setEditing(null)} />}
    <div className="ledger-toolbar">
      <label className="search-box"><Search size={17} /><input aria-label="Search transactions" placeholder="Search transactions" value={filter}
        onChange={(event) => { setFilter(event.target.value); setPage(0); }} /></label>
      <label className="input-with-icon"><ListFilter size={16} /><select aria-label="Filter by account" value={accountId} onChange={(event) => { setAccountId(event.target.value); setPage(0); }}>
        <option value="">All accounts</option><AccountOptions groups={accountGroups} />
      </select></label>
      <select aria-label="Filter by status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(0); }}>
        <option value="">All statuses</option>{Object.entries(statuses).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
      </select>
    </div>
    {!renderedRows.length ? <EmptyState title={data.accounts.length ? "No matching transactions" : "Create an account to start recording transactions"} /> : <div className="table-scroll"><table className="ledger-table">
      <thead>{table.getHeaderGroups().map((group) => <tr key={group.id}>{group.headers.map((header) => <th key={header.id} scope="col"
        aria-sort={header.column.getIsSorted() === "asc" ? "ascending" : header.column.getIsSorted() === "desc" ? "descending" : undefined}>
        {header.column.getCanSort() ? <button type="button" onClick={header.column.getToggleSortingHandler()}>
          {flexRender(header.column.columnDef.header, header.getContext())}<ArrowDownUp size={12} /></button>
          : flexRender(header.column.columnDef.header, header.getContext())}</th>)}</tr>)}</thead>
      <tbody>{renderedRows.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map((row) => <Fragment key={row.id}>
        <tr>{row.getVisibleCells().map((cell) => <td className={`ledger-${cell.column.id}`} key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}</tr>
        {expanded === row.id && data.entries.filter(({ parentTransactionId }) => parentTransactionId === row.id).map((child) => <tr className="split-detail" key={child.id}>
          <td /><td><ArrowLeftRight size={14} /> {child.notes || "Split item"}</td>{!selected && <td />}
          <td>{data.categories.find(({ id }) => id === child.categoryId)?.name ?? "Uncategorized"}</td>
          <td className="number">{formatMoney(child.amount, symbol, decimals)}</td><td colSpan={selected ? 3 : 2} />
        </tr>)}
        {editing === row.id && <tr><td colSpan={columns.length} className="editor-cell">
          <EntryEditor {...{ data, accountGroups, today, decimals }} entry={row.original} close={() => setEditing(null)} />
        </td></tr>}
      </Fragment>)}</tbody>
    </table></div>}
    {renderedRows.length > pageSize && <div className="pagination"><span>{currentPage * pageSize + 1}–{Math.min(renderedRows.length, (currentPage + 1) * pageSize)} of {renderedRows.length}</span>
      <button className="button secondary" type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
      <button className="button secondary" type="button" disabled={(currentPage + 1) * pageSize >= renderedRows.length} onClick={() => setPage(currentPage + 1)}>Next</button>
    </div>}
  </section>;
}
