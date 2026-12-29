"use client";

import Link from "next/link";
import { Fragment, startTransition, useEffect, useMemo, useOptimistic, useState } from "react";
import { ArrowDownUp, ArrowLeftRight, Check, ChevronDown, ListFilter, Lock, Plus, Search, X } from "lucide-react";
import { flexRender, getCoreRowModel, getFilteredRowModel, getSortedRowModel, useReactTable, type Cell, type ColumnDef, type SortingState } from "@tanstack/react-table";
import { Modal } from "../forms";
import { useApplyChange } from "../use-apply-change";
import type { AccountPickerGroup } from "@/db/accountSidebar";
import { runningLedgerBalance } from "@/domain/ledgerBalance";
import { formatMoney } from "@/domain/money";
import { largestFirst } from "@/domain/splits";
import { fill } from "@/i18n";
import { useLocale } from "@/i18n/client";
import { accountSelectGroups, CustomSelect } from "../custom-select";
import { dayLabel, EmptyState } from "../page";
import { QuickTransactionForm } from "../quick-transaction-form";
import { ReconcileAccount } from "../reconcile-account";
import { RollingMoney } from "../motion";
import { m } from "motion/react";
import { InlineEntryRow } from "./inline-entry-row";
import type { Entry, LedgerData, LedgerRow } from "./types";
import { useIsMobile } from "./use-is-mobile";

function SplitToggle({ names, expanded, onToggle }: { names: string[]; expanded: boolean; onToggle: () => void }) {
  const { t } = useLocale();
  const [first, ...others] = names;
  return (
    <button className="button subtle split-toggle" type="button" title={`${t.ledger.splitBadge}: ${names.join(", ")}`} onClick={onToggle} aria-expanded={expanded}>
      <span>{first}</span>
      <small><ChevronDown size={13} /> {others.length > 0 ? fill(t.ledger.splitMore, { count: others.length }) : t.ledger.splitBadge}</small>
    </button>
  );
}

/** Shows the new status at once, and goes back to the saved one if the change is refused. */
function StatusToggle({ id, status, labels, onError }: {
  id: string; status: "uncleared" | "cleared"; labels: Record<LedgerRow["status"], string>; onError: (error?: string) => void;
}) {
  const { t } = useLocale();
  const [shown, showStatus] = useOptimistic(status);
  const [, toggleAction] = useApplyChange((result) => onError(result.error));
  return (
    <button
      type="button"
      className={`pill status cleared-toggle ${shown}`}
      title={t.ledger.clickToToggleCleared}
      onClick={() => {
        const formData = new FormData();
        formData.set("operation", "ledger-toggle-status");
        formData.set("id", id);
        startTransition(() => {
          showStatus((current) => (current === "cleared" ? "uncleared" : "cleared"));
          toggleAction(formData);
        });
      }}
    >
      {shown === "cleared" && <Check size={13} />}
      {labels[shown]}
    </button>
  );
}

/** Unlike flexRender, doesn't treat the cell function as a component: that would rebuild every row whenever `columns` changes. */
function renderCell(cell: Cell<LedgerRow, unknown>) {
  const content = cell.column.columnDef.cell;
  return typeof content === "function" ? content(cell.getContext()) : content;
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
  const { locale, t, dateFormat, formatDate } = useLocale();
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
  const [toggleError, setToggleError] = useState<string>();

  const selected = data.accounts.find(({ id }) => id === accountId);
  const hasOpenAccount = data.accounts.some(({ closed }) => !closed);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== "n" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)) return;
      if (!hasOpenAccount || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      setEditing("new");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hasOpenAccount]);

  const splitChildrenByParent = useMemo(() => {
    const map = new Map<string, Entry[]>();
    for (const entry of data.entries) {
      if (!entry.parentTransactionId) continue;
      const list = map.get(entry.parentTransactionId) ?? [];
      list.push(entry);
      map.set(entry.parentTransactionId, list);
    }
    for (const [id, lines] of map) map.set(id, largestFirst(lines));
    return map;
  }, [data.entries]);

  const accountRows = useMemo(() => {
    const accounts = new Map(data.accounts.map(({ id, name }) => [id, name]));
    const categories = new Map(data.categories.map(({ id, name }) => [id, name]));
    const payees = new Map(data.payees.map(({ id, name }) => [id, name]));
    const byId = new Map(data.entries.map((entry) => [entry.id, entry]));
    return data.entries
      .filter((row) => !row.parentTransactionId && (!accountId || row.accountId === accountId))
      .map((row): LedgerRow => {
        const counterpart = row.transferTransactionId && byId.get(row.transferTransactionId);
        const splitNames = [...new Set((splitChildrenByParent.get(row.id) ?? [])
          .map((child) => (child.categoryId && categories.get(child.categoryId)) || t.common.uncategorized))];
        return {
          ...row,
          splitNames,
          accountName: accounts.get(row.accountId) ?? "",
          payeeName:
            (row.payeeId && payees.get(row.payeeId)) ||
            (counterpart && `${t.ledger.transferPrefix} · ${accounts.get(counterpart.accountId) ?? ""}`) ||
            (row.kind === "utang" && t.ledger.loanLabel) ||
            (row.kind === "opening_balance" && t.ledger.openingBalance) ||
            "",
          // Every part is named, so searching finds the transaction by any of them.
          categoryName: row.isSplitParent
            ? splitNames.join(", ")
            : (row.categoryId && categories.get(row.categoryId)) || (row.kind === "utang" ? t.ledger.loanActivity : ""),
        };
      });
  }, [data, accountId, splitChildrenByParent, t]);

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
            <time dateTime={row.original.date}>{formatDate(row.original.date)}</time>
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
            <SplitToggle names={row.original.splitNames} expanded={expanded === row.original.id}
              onToggle={() => setExpanded(expanded === row.original.id ? null : row.original.id)} />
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
          return <StatusToggle id={row.original.id} status={row.original.status} labels={statuses} onError={setToggleError} />;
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
              aria-label={`${t.common.edit} ${row.original.payeeName || ""} ${formatDate(row.original.date)}`}
            >
              {t.common.edit}
            </button>
          ),
      },
    ],
    [decimals, editing, expanded, formatDate, running, selected, statuses, symbol, t, today],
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
                <strong><RollingMoney amount={running.todayBalance} symbol={symbol} decimals={decimals} /></strong> {t.ledger.todayWord}
                {selected.balance !== running.todayBalance && (
                  <>
                    {" "}
                    · <RollingMoney amount={selected.balance} symbol={symbol} decimals={decimals} /> {t.ledger.includingUpcoming}
                  </>
                )}
              </p>
              {lastReconciled && <p>{t.ledger.lastReconciled} {dayLabel(lastReconciled, true, locale, dateFormat)}</p>}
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

      {toggleError && (
        <div className="ledger-banner">
          <p className="form-error" role="alert">
            {toggleError}
          </p>
        </div>
      )}

      {isMobile && editing && (
        <Modal title={editing === "new" ? t.ledger.newTransactionTitle : t.ledger.editTransactionTitle} onClose={() => setEditing(null)}>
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
            focusAmount={editing === "new"}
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
        </Modal>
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
                          {renderCell(cell)}
                        </td>
                      ))}
                    </tr>
                  )}
                  {expanded === row.id && (isMobile || editing !== row.id) &&
                    (splitChildrenByParent.get(row.id) ?? [])
                      .map((child) => (
                        <m.tr className="split-detail" key={child.id} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.18 }}>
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
                        </m.tr>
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
