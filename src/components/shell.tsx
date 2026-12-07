"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, ArrowLeftRight, CalendarClock, ChevronRight, CircleHelp, Layers3, Plus, Settings2, UsersRound, Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import type { AccountPickerGroup } from "@/db/accountSidebar";
import type { ledgerWorkspace } from "@/db/ledger";
import { formatMoney } from "@/domain/money";
import { Modal } from "./forms";
import { QuickTransactionForm } from "./quick-transaction-form";
import { ThemeControl } from "./theme-control";

const navigation = [
  { label: "Budget", href: "/", icon: Layers3 },
  { label: "Transactions", href: "/ledger", icon: ArrowLeftRight },
  { label: "Forecast", href: "/forecast", icon: CalendarClock },
  { label: "Utang", href: "/utang", icon: UsersRound },
  { label: "Analytics", href: "/analytics", icon: Activity },
  { label: "Settings", href: "/settings", icon: Settings2 },
];

type AccountLink = { id: string; name: string; balance: number; onBudget: boolean };
type LedgerData = ReturnType<typeof ledgerWorkspace>;

export type QuickAddData = {
  accounts: LedgerData["accounts"];
  accountGroups: AccountPickerGroup[];
  payees: LedgerData["payees"];
  categories: LedgerData["categories"];
  categoryGroups: LedgerData["categoryGroups"];
  payeeRules: LedgerData["payeeRules"];
  today: string;
};

export function Sidebar({
  accountLayout,
  symbol,
  decimals,
  quickAdd,
}: {
  accountLayout: { groups: { id: string; name: string; accounts: AccountLink[] }[]; ungrouped: AccountLink[] };
  symbol: string;
  decimals: number;
  quickAdd: QuickAddData;
}) {
  const path = usePathname();
  const [quickOpen, setQuickOpen] = useState(false);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem("saku-sidebar-width");
    if (saved) {
      const parsed = Number(saved);
      if (Number.isFinite(parsed) && parsed >= 190 && parsed <= 360) {
        document.documentElement.style.setProperty("--sidebar-width", `${parsed}px`);
      }
    }
  }, []);

  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(true);
    const onMove = (moveEvent: PointerEvent) => {
      const next = Math.min(360, Math.max(190, Math.round(moveEvent.clientX)));
      document.documentElement.style.setProperty("--sidebar-width", `${next}px`);
    };
    const onUp = (upEvent: PointerEvent) => {
      setDragging(false);
      const finalWidth = Math.min(360, Math.max(190, Math.round(upEvent.clientX)));
      window.localStorage.setItem("saku-sidebar-width", String(finalWidth));
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const resetSidebarWidth = () => {
    document.documentElement.style.removeProperty("--sidebar-width");
    window.localStorage.removeItem("saku-sidebar-width");
  };

  const groups = accountLayout.groups.filter(({ accounts }) => accounts.length > 0);
  const ungrouped = accountLayout.ungrouped;
  const hasOpenAccount = quickAdd.accounts.some(({ closed }) => !closed);
  const activeAccount =
    quickOpen && path === "/ledger" && typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("account") ?? undefined
      : undefined;

  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") void navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "n" || event.ctrlKey || event.metaKey || event.altKey) return;
      if (path === "/ledger" || !hasOpenAccount) return;
      const target = event.target as HTMLElement | null;
      if (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)) return;
      event.preventDefault();
      setQuickOpen(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [path, hasOpenAccount]);

  const accountLinks = (entries: AccountLink[]) =>
    entries.map((account) => (
      <Link key={account.id} href={`/ledger?account=${encodeURIComponent(account.id)}`}>
        <span className={`account-dot ${account.onBudget ? "" : "other"}`} />
        <span className="account-name">{account.name}</span>
        <span className="number">{formatMoney(account.balance, symbol, decimals)}</span>
      </Link>
    ));

  return (
    <aside className="sidebar">
      <div className="sidebar-heading">
        <Link className="brand" href="/">
          <span className="brand-mark">
            <Wallet size={20} strokeWidth={2.2} />
          </span>
          <span>
            <strong>Saku</strong>
            <small>Personal budget</small>
          </span>
        </Link>
        <div className="sidebar-heading-actions">
          <button
            type="button"
            className="button primary mobile-quick-add"
            disabled={!hasOpenAccount}
            onClick={() => setQuickOpen(true)}
            aria-label="Add transaction"
          >
            <Plus size={16} /> Add
          </button>
          <ThemeControl />
        </div>
      </div>

      <button
        type="button"
        className="button primary sidebar-quick-add"
        disabled={!hasOpenAccount}
        onClick={() => setQuickOpen(true)}
        title="Add transaction (N)"
      >
        <Plus size={17} /> Add transaction
      </button>

      <nav className="main-nav" aria-label="Workspace">
        {navigation.map(({ label, href, icon: Icon }) => {
          const current = path === href || path.startsWith(href === "/" ? "/budget/" : `${href}/`);
          return (
            <Link key={href} href={href} aria-current={current ? "page" : undefined} className={current ? "active" : ""}>
              <Icon size={18} strokeWidth={1.8} />
              <span>{label}</span>
              {current && <ChevronRight className="nav-current" size={15} />}
            </Link>
          );
        })}
      </nav>

      <section className="nav-accounts" aria-label="Accounts">
        <div className="nav-section">
          Accounts{" "}
          <Link href="/settings#accounts" aria-label="Manage accounts">
            <Settings2 size={15} />
          </Link>
        </div>
        {groups.map((group) => (
          <div className="nav-account-list" key={group.id}>
            <h2>{group.name}</h2>
            {accountLinks(group.accounts)}
          </div>
        ))}
        {ungrouped.length > 0 && (
          <div className="nav-account-list">
            {groups.length > 0 && <h2>Ungrouped</h2>}
            {accountLinks(ungrouped)}
          </div>
        )}
        {groups.length === 0 && ungrouped.length === 0 && (
          <Link className="nav-placeholder" href="/settings#accounts">
            Add an account
          </Link>
        )}
      </section>

      <Link className="sidebar-footer" href="/settings/import">
        <CircleHelp size={17} /> Import an Actual backup
      </Link>

      <div
        className={`sidebar-resizer ${dragging ? "dragging" : ""}`}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        title="Drag to resize sidebar (double-click to reset)"
        onPointerDown={startResize}
        onDoubleClick={resetSidebarWidth}
      />

      {quickOpen && (
        <Modal title="Add transaction" onClose={() => setQuickOpen(false)}>
          <QuickTransactionForm
            accounts={quickAdd.accounts}
            accountGroups={quickAdd.accountGroups}
            payees={quickAdd.payees}
            categories={quickAdd.categories}
            categoryGroups={quickAdd.categoryGroups}
            payeeRules={quickAdd.payeeRules}
            today={quickAdd.today}
            symbol={symbol}
            decimals={decimals}
            initialAccountId={activeAccount}
            onSuccess={() => setQuickOpen(false)}
            onCancel={() => setQuickOpen(false)}
          />
        </Modal>
      )}
    </aside>
  );
}
