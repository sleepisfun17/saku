"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, ArrowLeftRight, BookOpen, CalendarClock, ChevronRight, CircleHelp, Ellipsis, Layers3, Plus, ReceiptText, Settings2, UsersRound, Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import { m } from "motion/react";
import type { AccountPickerGroup } from "@/db/accountSidebar";
import type { ledgerWorkspace } from "@/db/ledger";
import { useLocale } from "@/i18n/client";
import { LocaleControl } from "./locale-control";
import { Modal } from "./forms";
import { RollingMoney, SPRING_CONTROL } from "./motion";
import { QuickTransactionForm } from "./quick-transaction-form";
import { ThemeControl } from "./theme-control";

type NavKey = "budget" | "transactions" | "bills" | "forecast" | "loans" | "analytics" | "guide" | "settings";
const navigation: { key: NavKey; href: string; icon: typeof Layers3 }[] = [
  { key: "budget", href: "/", icon: Layers3 },
  { key: "transactions", href: "/ledger", icon: ArrowLeftRight },
  { key: "bills", href: "/bills", icon: ReceiptText },
  { key: "forecast", href: "/forecast", icon: CalendarClock },
  { key: "loans", href: "/utang", icon: UsersRound },
  { key: "analytics", href: "/analytics", icon: Activity },
  { key: "guide", href: "/guide", icon: BookOpen },
  { key: "settings", href: "/settings", icon: Settings2 },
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
  const { t } = useLocale();
  const path = usePathname();
  const [quickOpen, setQuickOpen] = useState(false);
  const [sheet, setSheet] = useState<"accounts" | "more" | null>(null);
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
      if (path === "/ledger" || !hasOpenAccount || document.querySelector("dialog[open]")) return;
      const target = event.target as HTMLElement | null;
      if (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)) return;
      event.preventDefault();
      setQuickOpen(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [path, hasOpenAccount]);

  const isCurrent = (href: string) => path === href || path.startsWith(href === "/" ? "/budget/" : `${href}/`);
  const closeSheet = () => setSheet(null);
  const tabKeys: NavKey[] = ["budget", "transactions"];
  const moreLinks = navigation.filter(({ key }) => !tabKeys.includes(key));

  const tabLink = (key: NavKey) => {
    const { href, icon: Icon } = navigation.find((item) => item.key === key)!;
    return (
      <Link href={href} aria-current={isCurrent(href) ? "page" : undefined}>
        <Icon size={21} strokeWidth={1.8} />
        <span>{t.nav[key]}</span>
      </Link>
    );
  };

  const accountLinks = (entries: AccountLink[]) =>
    entries.map((account) => (
      <Link key={account.id} href={`/ledger?account=${encodeURIComponent(account.id)}`} onClick={closeSheet}>
        <span className={`account-dot ${account.onBudget ? "" : "other"}`} />
        <span className="account-name">{account.name}</span>
        <RollingMoney amount={account.balance} symbol={symbol} decimals={decimals} />
      </Link>
    ));

  const accountLists = (
    <>
        {groups.map((group) => (
          <div className="nav-account-list" key={group.id}>
            <h2>{group.name}</h2>
            {accountLinks(group.accounts)}
          </div>
        ))}
        {ungrouped.length > 0 && (
          <div className="nav-account-list">
            {groups.length > 0 && <h2>{t.nav.ungrouped}</h2>}
            {accountLinks(ungrouped)}
          </div>
        )}
        {groups.length === 0 && ungrouped.length === 0 && (
          <Link className="nav-placeholder" href="/settings#accounts" onClick={closeSheet}>
            {t.nav.addAccount}
          </Link>
        )}
    </>
  );

  return (
    <>
    <aside className="sidebar">
      <div className="sidebar-heading">
        <Link className="brand" href="/">
          <span className="brand-mark">
            <Wallet size={20} strokeWidth={2.2} />
          </span>
          <span>
            <strong>Saku</strong>
            <small>{t.nav.brandSubtitle}</small>
          </span>
        </Link>
        <div className="sidebar-heading-actions">
          <LocaleControl />
          <ThemeControl />
        </div>
      </div>

      <button
        type="button"
        className="button primary sidebar-quick-add"
        disabled={!hasOpenAccount}
        onClick={() => setQuickOpen(true)}
        title={`${t.nav.addTransaction} (N)`}
      >
        <Plus size={17} /> {t.nav.addTransaction}
      </button>

      <nav className="main-nav" aria-label={t.ui.workspace}>
        {navigation.map(({ key, href, icon: Icon }) => {
          const current = isCurrent(href);
          return (
            <Link key={href} href={href} aria-current={current ? "page" : undefined} className={current ? "active" : ""}>
              {current && <m.span layoutId="nav-active" className="nav-active-pill" transition={SPRING_CONTROL} aria-hidden="true" />}
              <Icon size={18} strokeWidth={1.8} />
              <span>{t.nav[key]}</span>
              {current && <ChevronRight className="nav-current" size={15} />}
            </Link>
          );
        })}
      </nav>

      <section className="nav-accounts" aria-label={t.nav.accounts}>
        <div className="nav-section">
          {t.nav.accounts}{" "}
          <Link href="/settings#accounts" aria-label={t.nav.manageAccounts}>
            <Settings2 size={15} />
          </Link>
        </div>
        {accountLists}
      </section>

      <Link className="sidebar-footer" href="/settings/import">
        <CircleHelp size={17} /> {t.nav.importActual}
      </Link>

      <div
        className={`sidebar-resizer ${dragging ? "dragging" : ""}`}
        role="separator"
        aria-orientation="vertical"
        aria-label={t.ui.resizeSidebar}
        title={t.ui.resizeSidebarHint}
        onPointerDown={startResize}
        onDoubleClick={resetSidebarWidth}
      />

      {quickOpen && (
        <Modal title={t.nav.addTransaction} onClose={() => setQuickOpen(false)}>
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
            focusAmount
            onSuccess={() => setQuickOpen(false)}
            onCancel={() => setQuickOpen(false)}
          />
        </Modal>
      )}
    </aside>

    <nav className="tab-bar" aria-label={t.ui.workspace}>
      {tabLink("budget")}
      {tabLink("transactions")}
      <button type="button" className="tab-add" disabled={!hasOpenAccount} onClick={() => setQuickOpen(true)} aria-label={t.nav.addTransaction}>
        <span className="tab-add-icon"><Plus size={24} /></span>
        <span>{t.nav.addShort}</span>
      </button>
      <button type="button" aria-haspopup="dialog" onClick={() => setSheet("accounts")}>
        <Wallet size={21} strokeWidth={1.8} />
        <span>{t.nav.accounts}</span>
      </button>
      <button type="button" aria-haspopup="dialog" aria-current={moreLinks.some(({ href }) => isCurrent(href)) ? "page" : undefined} onClick={() => setSheet("more")}>
        <Ellipsis size={21} />
        <span>{t.nav.more}</span>
      </button>
    </nav>

    {sheet === "accounts" && (
      <Modal title={t.nav.accounts} onClose={closeSheet}>
        <div className="sheet-list">
          {accountLists}
          <Link href="/settings#accounts" onClick={closeSheet}><Settings2 size={18} /> {t.nav.manageAccounts}</Link>
        </div>
      </Modal>
    )}
    {sheet === "more" && (
      <Modal title={t.nav.more} onClose={closeSheet}>
        <div className="sheet-list">
          {moreLinks.map(({ key, href, icon: Icon }) => (
            <Link key={key} href={href} aria-current={isCurrent(href) ? "page" : undefined} onClick={closeSheet}>
              <Icon size={18} /> {t.nav[key]}
            </Link>
          ))}
          <Link href="/settings/import" onClick={closeSheet}><CircleHelp size={18} /> {t.nav.importActual}</Link>
        </div>
      </Modal>
    )}
    </>
  );
}
