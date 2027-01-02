"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, startTransition, useEffect, useCallback, useMemo, useOptimistic, useRef, useState, useTransition, type MouseEvent, type ReactNode } from "react";
import { ArrowDownUp, ArrowLeftRight, Check, ChevronDown, Copy, HandCoins, ListFilter, Lock, Pencil, Plus, Search, Trash2, Undo2, X } from "lucide-react";
import { breakableName } from "../page";
import { ContextMenu, menuPosition, type MenuItem } from "../context-menu";
import { Modal } from "../forms";
import { useApplyChange } from "../use-apply-change";
import { useConfirm } from "../use-confirm";
import { showPageProgress } from "../page-progress";
import type { AccountPickerGroup } from "@/db/accountSidebar";
import type { LedgerPage } from "@/db/ledgerPage";
import { ledgerHref, ledgerPageSize, splitFilter, transfersFilter, uncategorizedFilter, type LedgerQuery, type LedgerSort } from "@/domain/ledgerQuery";
import { formatMoney } from "@/domain/money";
import { largestFirst } from "@/domain/splits";
import { fill } from "@/i18n";
import { useLocale } from "@/i18n/client";
import { accountSelectGroups, CustomSelect } from "../custom-select";
import { dayLabel, EmptyState } from "../page";
import { QuickTransactionForm } from "../quick-transaction-form";
import { ReconcileAccount } from "../reconcile-account";
import { EASE_EXIT, EASE_OUT, RollingMoney } from "../motion";
import { AnimatePresence, m } from "motion/react";
import { InlineEntryRow } from "./inline-entry-row";
import type { EditField, Entry, LedgerRow } from "./types";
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

const editFields: string[] = ["date", "payeeName", "notes", "accountName", "categoryName", "payment", "deposit"] satisfies EditField[];
const selectedText = () => window.getSelection()?.toString() ?? "";

/** `id` names the column's CSS classes. Columns with `sort` can be sorted. */
type Column = { id: string; header: string; sort?: LedgerSort; cell: (row: LedgerRow) => ReactNode };
/** These start with the largest amount. Text starts at A. */
const largestFirstSorts: LedgerSort[] = ["date", "payment", "deposit"];
/** Typing waits this long before it searches. */
const searchDelay = 200;

export function Ledger({
  data,
  query,
  accountGroups,
  today,
  symbol,
  decimals,
  reconciledDates,
}: {
  data: LedgerPage;
  query: LedgerQuery;
  accountGroups: AccountPickerGroup[];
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
  const router = useRouter();
  const [navigating, startNavigation] = useTransition();
  // The controls show a new choice at once, while its transactions load.
  const [shown, showQuery] = useOptimistic(query);
  const [searchText, setSearchText] = useState(query.search);
  const searchTimer = useRef<number | undefined>(undefined);
  const show = (change: Partial<LedgerQuery>) => {
    window.clearTimeout(searchTimer.current);
    searchTimer.current = undefined;
    const next = { ...shown, search: searchText.trim(), page: 1, ...change };
    startNavigation(() => {
      showQuery(next);
      router.replace(ledgerHref(next), { scroll: false });
    });
  };
  const showRef = useRef(show);
  useEffect(() => { showRef.current = show; });
  useEffect(() => () => window.clearTimeout(searchTimer.current), []);
  // A link can change the search too. Text still being typed or loaded stays.
  useEffect(() => {
    if (!navigating && searchTimer.current === undefined) setSearchText((text) => (text.trim() === query.search ? text : query.search));
  }, [query, navigating]);
  const [editing, setEditing] = useState<string | null>(null);
  const [startAt, setStartAt] = useState<{ field?: EditField; copyOf?: Entry }>({});
  const unsavedDraft = useRef(false);
  const onDraftChange = useCallback((unsaved: boolean) => { unsavedDraft.current = unsaved; }, []);
  const [reminder, setReminder] = useState(0);
  /** Opens a transaction for editing, unless that would throw away what was typed in another one. */
  const openEditor = (id: string, start: typeof startAt = {}) => {
    if (editing && unsavedDraft.current) {
      setReminder((count) => count + 1);
      return;
    }
    setReminder(0);
    setStartAt(start);
    setEditing(id);
  };
  const openEditorRef = useRef(openEditor);
  useEffect(() => { openEditorRef.current = openEditor; });
  const [expanded, setExpanded] = useState<string | null>(null);
  const [lastEntryDate, setLastEntryDate] = useState(today);
  const [rowError, setRowError] = useState<string>();
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The row it is about can be far down the page.
    if (rowError) errorRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [rowError]);
  const [, changeRow] = useApplyChange((result) => setRowError(result.error));
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const { confirming: confirmDelete, confirm, reset: cancelDelete } = useConfirm();
  const closeMenu = () => {
    setMenu(null);
    cancelDelete();
  };
  // Right-clicking can itself select a word, so this looks at what was selected before the press.
  const selectedBefore = useRef("");

  // A draft belongs to the account it was started in.
  const [openAccount, setOpenAccount] = useState(query.account);
  if (openAccount !== query.account) {
    setOpenAccount(query.account);
    setEditing(null);
    setExpanded(null);
  }

  const selected = data.accounts.find(({ id }) => id === query.account);
  const hasOpenAccount = data.accounts.some(({ closed }) => !closed);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== "n" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)) return;
      if (!hasOpenAccount || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      openEditorRef.current("new");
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

  const rows = useMemo(() => {
    const accounts = new Map(data.accounts.map(({ id, name }) => [id, name]));
    const categories = new Map(data.categories.map(({ id, name }) => [id, name]));
    const payees = new Map(data.payees.map(({ id, name }) => [id, name]));
    const byId = new Map(data.entries.map((entry) => [entry.id, entry]));
    return data.rowIds.map((id) => byId.get(id)!)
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
          categoryName: row.isSplitParent
            ? splitNames.join(", ")
            : (row.categoryId && categories.get(row.categoryId)) || (row.kind === "utang" ? t.ledger.loanActivity : ""),
        };
      });
  }, [data, splitChildrenByParent, t]);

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
      { value: transfersFilter, label: t.ledger.transfersGroup },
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

  const hasActiveFilters = Boolean(searchText || shown.status || shown.category || shown.payee);
  const { running } = data;
  const lastReconciled = selected ? reconciledDates[selected.id] : null;

  const columns: Column[] = [
    {
      id: "date",
      header: t.common.date,
      sort: "date",
      cell: (row) => (
        <>
          <time dateTime={row.date}>{formatDate(row.date)}</time>
          {row.date >= today && (
            <small className="ledger-date-hint">{row.date === today ? t.common.today : t.common.upcoming}</small>
          )}
        </>
      ),
    },
    { id: "payeeName", header: t.common.payee, sort: "payeeName", cell: (row) => (
      <>
        <strong>{row.payeeName || "—"}</strong>
        {data.coveredPayments?.[row.id] && <small className="ledger-cover">{fill(t.ledger.coverFor, { name: data.coveredPayments[row.id]! })}</small>}
      </>
    ) },
    {
      id: "notes",
      header: t.common.notes,
      sort: "notes",
      cell: (row) => (row.notes ? <span className="ledger-note" title={row.notes}>{row.notes}</span> : <span className="muted">—</span>),
    },
    ...(!selected ? [{ id: "accountName", header: t.common.account, sort: "accountName", cell: (row) => row.accountName } satisfies Column] : []),
    {
      id: "categoryName",
      header: t.common.category,
      sort: "categoryName",
      cell: (row) =>
        row.isSplitParent ? (
          <SplitToggle names={row.splitNames} expanded={expanded === row.id} onToggle={() => setExpanded(expanded === row.id ? null : row.id)} />
        ) : (
          breakableName(row.categoryName || "—")
        ),
    },
    {
      id: "payment",
      header: t.ledger.payment,
      sort: "payment",
      cell: (row) => (row.amount < 0 ? <span className="number">{formatMoney(Math.abs(row.amount), symbol, decimals)}</span> : null),
    },
    {
      id: "deposit",
      header: t.ledger.deposit,
      sort: "deposit",
      cell: (row) => (row.amount > 0 ? <span className="number color-positive">{formatMoney(row.amount, symbol, decimals)}</span> : null),
    },
    ...(running
      ? [{
          id: "running-balance",
          header: t.ledger.balance,
          cell: (row) => <span className="number">{formatMoney(running.byTransaction[row.id]!, symbol, decimals)}</span>,
        } satisfies Column]
      : []),
    {
      id: "status",
      header: t.common.status,
      sort: "status",
      cell: (row) =>
        row.status === "reconciled" || row.kind === "utang" ? (
          <span className={`pill status ${row.status}`}>
            {row.status === "reconciled" && <Lock size={12} />}
            {statuses[row.status]}
          </span>
        ) : (
          <StatusToggle id={row.id} status={row.status} labels={statuses} onError={setRowError} />
        ),
    },
    {
      id: "edit",
      header: "",
      cell: (row) =>
        row.kind === "utang" ? null : (
          <button
            className="icon-button ledger-edit"
            type="button"
            onClick={() => openEditor(row.id)}
            title={t.common.edit}
            aria-label={`${t.common.edit} ${row.payeeName || ""} ${formatDate(row.date)}`}
          >
            <Pencil size={16} aria-hidden="true" />
            <span>{t.common.edit}</span>
          </button>
        ),
    },
  ];
  const onRowClick = (row: Entry, event: MouseEvent<HTMLElement>) => {
    const target = event.target as Element;
    if (row.kind === "utang" || target.closest("button, a") || selectedText()) return;
    const column = target.closest<HTMLElement>("td")?.dataset.column;
    const field = editFields.includes(column ?? "") ? (column as EditField) : undefined;
    // On narrow screens the whole card opens the dialog.
    if (field || isMobile) openEditor(row.id, { field });
  };
  const onRowMenu = (row: Entry, event: MouseEvent<HTMLElement>) => {
    const position = selectedBefore.current ? null : menuPosition(event);
    selectedBefore.current = "";
    if (!position) return;
    event.preventDefault();
    cancelDelete();
    setMenu({ id: row.id, ...position });
  };
  const menuItems = (row: LedgerRow): MenuItem[] => {
    const payee = row.kind === "transfer" ? transfersFilter : data.payees.find(({ id }) => id === row.payeeId)?.name.trim().toLowerCase();
    const onlyPayee: MenuItem[] = payee && shown.payee !== payee
      ? [{
          id: "payee",
          label: fill(t.ledger.menu.onlyPayee, { payee: row.kind === "transfer" ? t.ledger.transfersGroup : row.payeeName }),
          icon: <ListFilter size={15} />,
          onSelect: () => show({ payee }),
        }]
      : [];
    if (row.kind === "utang") {
      return [
        {
          id: "loans",
          label: t.ledger.menu.openLoans,
          icon: <HandCoins size={15} />,
          onSelect: () => {
            showPageProgress("/utang");
            router.push("/utang");
          },
        },
        ...onlyPayee,
      ];
    }
    const change = (operation: string) => {
      const form = new FormData();
      form.set("operation", operation);
      form.set("id", row.id);
      startTransition(() => changeRow(form));
    };
    const counterpart = data.entries.find(({ id }) => id === row.transferTransactionId);
    const imported = Boolean(counterpart?.parentTransactionId)
      || (splitChildrenByParent.get(row.id) ?? []).some(({ kind }) => kind === "transfer");
    const reconciled = row.status === "reconciled" ? t.ledger.menu.reconciledLocked : undefined;
    return [
      { id: "edit", label: t.common.edit, icon: <Pencil size={15} />, onSelect: () => openEditor(row.id) },
      ...(imported || row.kind === "opening_balance" || !hasOpenAccount
        ? []
        : [{
            id: "duplicate",
            label: t.ledger.menu.duplicate,
            icon: <Copy size={15} />,
            onSelect: () => openEditor("new", { field: row.amount > 0 ? "deposit" : "payment", copyOf: row }),
          }]),
      {
        id: "status",
        label: row.status === "uncleared" ? t.ledger.markCleared : t.ledger.menu.markUncleared,
        icon: row.status === "uncleared" ? <Check size={15} /> : <Undo2 size={15} />,
        blocked: reconciled,
        onSelect: () => change("ledger-toggle-status"),
      },
      ...onlyPayee,
      {
        id: "delete",
        label: confirmDelete ? t.common.confirmDelete : t.common.delete,
        icon: <Trash2 size={15} />,
        danger: true,
        blocked: reconciled ?? (imported ? t.ledger.menu.importedLocked : undefined),
        onSelect: () => {
          if (!confirm()) return false;
          if (editing === row.id) setEditing(null);
          change("ledger-delete");
        },
      },
    ];
  };
  const menuRow = menu && rows.find(({ id }) => id === menu.id);
  const sortBy = (sort: LedgerSort) =>
    show({ sort, descending: shown.sort === sort ? !shown.descending : largestFirstSorts.includes(sort) });

  const firstShown = (query.page - 1) * ledgerPageSize;
  const copyOf = editing === "new" ? startAt.copyOf : undefined;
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
            />
          )}
          <button
            type="button"
            className="button primary"
            disabled={!hasOpenAccount}
            onClick={() => (editing === "new" ? setEditing(null) : openEditor("new"))}
          >
            <Plus size={17} /> {t.ledger.newTransactionBtn}
          </button>
        </div>
      </header>

      {rowError && (
        <div className="ledger-banner" ref={errorRef}>
          <p className="form-error" role="alert">
            {rowError}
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
            initialAccountId={query.account || undefined}
            focusAmount={editing === "new" || startAt.field === "payment" || startAt.field === "deposit"}
            entry={editingEntry}
            copyOf={copyOf}
            childrenEntries={splitChildrenByParent.get((editingEntry ?? copyOf)?.id ?? "") ?? []}
            linkedEntry={
              data.entries.find(({ id }) => id === (editingEntry ?? copyOf)?.transferTransactionId)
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
            value={searchText}
            onChange={(event) => {
              setSearchText(event.target.value);
              window.clearTimeout(searchTimer.current);
              searchTimer.current = window.setTimeout(() => showRef.current({}), searchDelay);
            }}
            // Clicking a link leaves the box first. A search sent after that would cancel the link.
            onBlur={() => { if (searchTimer.current !== undefined) show({}); }}
          />
        </label>
        <CustomSelect
          ariaLabel={t.ledger.filterByAccount}
          leadingIcon={<ListFilter size={16} />}
          value={shown.account}
          options={[{ value: "", label: t.common.allAccounts }]}
          groups={accountSelectGroups(accountGroups)}
          onChange={(account) => show({ account })}
        />
        <CustomSelect
          ariaLabel={t.ledger.filterByPayee}
          value={shown.payee}
          options={payeeFilterOptions}
          onChange={(payee) => show({ payee })}
        />
        <CustomSelect
          ariaLabel={t.ledger.filterByCategory}
          value={shown.category}
          options={[
            { value: "", label: t.ledger.allCategories },
            { value: uncategorizedFilter, label: t.common.uncategorized },
            { value: splitFilter, label: t.ledger.splitBadge },
          ]}
          groups={categoryFilterGroups}
          onChange={(category) => show({ category })}
        />
        <CustomSelect
          ariaLabel={t.ledger.filterByStatus}
          value={shown.status}
          options={[
            { value: "", label: t.ledger.allStatuses },
            ...Object.entries(statuses).map(([value, label]) => ({ value, label })),
          ]}
          onChange={(status) => show({ status: status as LedgerQuery["status"] })}
        />
        {hasActiveFilters && (
          <button
            type="button"
            className="button subtle"
            onClick={() => {
              setSearchText("");
              show({ search: "", status: "", category: "", payee: "" });
            }}
          >
            <X size={15} /> {t.ledger.clearFilters}
          </button>
        )}
      </div>

      {!rows.length && editing !== "new" ? (
        <EmptyState title={data.accounts.length ? t.ledger.emptyNoMatch : t.ledger.emptyNoAccounts} />
      ) : (
        <div className="table-scroll" aria-busy={navigating}>
          <table className="ledger-table">
            <thead>
              <tr>
                {columns.map(({ id, header, sort }) => (
                  <th
                    key={id}
                    scope="col"
                    className={["payment", "deposit", "running-balance"].includes(id) ? `ledger-col-${id} ledger-${id}` : `ledger-col-${id}`}
                    aria-sort={sort && shown.sort === sort ? (shown.descending ? "descending" : "ascending") : undefined}
                  >
                    {sort ? (
                      <button type="button" onClick={() => sortBy(sort)}>
                        {header}
                        <ArrowDownUp size={12} />
                      </button>
                    ) : (
                      header
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!isMobile && editing === "new" && (
                <InlineEntryRow
                  key={copyOf ? `copy-${copyOf.id}` : "new-inline"}
                  data={data}
                  copyOf={copyOf}
                  focusField={startAt.field}
                  reminder={reminder}
                  onDraftChange={onDraftChange}
                  accountGroups={accountGroups}
                  initialAccountId={query.account || undefined}
                  defaultDate={copyOf ? today : lastEntryDate}
                  showAccountColumn={!selected}
                  hasRunningBalance={Boolean(running)}
                  colSpan={columns.length}
                  symbol={symbol}
                  decimals={decimals}
                  onSavedNew={(dateUsed) => (copyOf ? setEditing(null) : setLastEntryDate(dateUsed))}
                  onClose={() => setEditing(null)}
                />
              )}
              {rows.map((row) => (
                <Fragment key={row.id}>
                  {!isMobile && editing === row.id ? (
                    <InlineEntryRow
                      key={`edit-${row.id}`}
                      data={data}
                      accountGroups={accountGroups}
                      entry={row}
                      focusField={startAt.field}
                      reminder={reminder}
                      onDraftChange={onDraftChange}
                      defaultDate={row.date}
                      showAccountColumn={!selected}
                      hasRunningBalance={Boolean(running)}
                      colSpan={columns.length}
                      symbol={symbol}
                      decimals={decimals}
                      onSavedNew={() => setEditing(null)}
                      onClose={() => setEditing(null)}
                    />
                  ) : (
                    <tr
                      className={`${row.kind === "utang" ? "" : "ledger-row"} ${menuRow?.id === row.id ? "menu-open" : ""}`}
                      onClick={(event) => onRowClick(row, event)}
                      onPointerDown={() => { selectedBefore.current = selectedText(); }}
                      onContextMenu={(event) => onRowMenu(row, event)}
                    >
                      {columns.map(({ id, cell }) => (
                        <td className={`ledger-${id}`} data-column={id} key={id}>
                          {cell(row)}
                        </td>
                      ))}
                    </tr>
                  )}
                  <AnimatePresence initial={false}>
                    {expanded === row.id && (isMobile || editing !== row.id) &&
                      (splitChildrenByParent.get(row.id) ?? [])
                        .map((child) => (
                          <m.tr
                            className="split-detail"
                            key={child.id}
                            onPointerDown={() => { selectedBefore.current = selectedText(); }}
                            onContextMenu={(event) => onRowMenu(row, event)}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1, transition: { duration: 0.16, ease: EASE_OUT } }}
                            exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_EXIT } }}
                          >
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
                  </AnimatePresence>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data.total > ledgerPageSize && (
        <div className="pagination">
          <span>
            {firstShown + 1}–{firstShown + rows.length} {t.common.of} {data.total}
          </span>
          <button className="button secondary" type="button" disabled={shown.page === 1} onClick={() => show({ page: shown.page - 1 })}>
            {t.common.previous}
          </button>
          <button
            className="button secondary"
            type="button"
            disabled={shown.page * ledgerPageSize >= data.total}
            onClick={() => show({ page: shown.page + 1 })}
          >
            {t.common.next}
          </button>
        </div>
      )}

      <AnimatePresence>
        {menu && menuRow && (
          <ContextMenu
            key={`${menu.id}:${menu.x}:${menu.y}`}
            x={menu.x}
            y={menu.y}
            label={fill(t.ledger.menu.label, { name: menuRow.payeeName || formatDate(menuRow.date) })}
            items={menuItems(menuRow)}
            onClose={closeMenu}
          />
        )}
      </AnimatePresence>
    </section>
  );
}
