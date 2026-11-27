"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, ArrowLeftRight, CalendarClock, ChevronRight, CircleHelp, Layers3, Settings2, UsersRound, Wallet } from "lucide-react";
import { useEffect } from "react";
import { formatMoney } from "@/domain/money";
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

export function Sidebar({ accountLayout, symbol, decimals }: {
  accountLayout: { groups: { id: string; name: string; accounts: AccountLink[] }[]; ungrouped: AccountLink[] }; symbol: string; decimals: number;
}) {
  const path = usePathname();
  const groups = accountLayout.groups.filter(({ accounts }) => accounts.length > 0);
  const ungrouped = accountLayout.ungrouped;
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") void navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  const accountLinks = (entries: AccountLink[]) => entries.map((account) => <Link key={account.id} href={`/ledger?account=${encodeURIComponent(account.id)}`}>
    <span className={`account-dot ${account.onBudget ? "" : "other"}`} /><span className="account-name">{account.name}</span>
    <span className="number">{formatMoney(account.balance, symbol, decimals)}</span>
  </Link>);
  return <aside className="sidebar">
    <div className="sidebar-heading">
      <Link className="brand" href="/">
        <span className="brand-mark"><Wallet size={20} strokeWidth={2.2} /></span>
        <span><strong>Saku</strong><small>Personal budget</small></span>
      </Link>
      <ThemeControl />
    </div>
    <nav className="main-nav" aria-label="Workspace">
      {navigation.map(({ label, href, icon: Icon }) => {
        const current = href === "/" ? path === href : path === href || path.startsWith(`${href}/`);
        return <Link key={href} href={href} aria-current={current ? "page" : undefined} className={current ? "active" : ""}>
          <Icon size={18} strokeWidth={1.8} /><span>{label}</span>{current && <ChevronRight className="nav-current" size={15} />}
        </Link>;
      })}
    </nav>
    <section className="nav-accounts" aria-label="Accounts">
      <div className="nav-section">Accounts <Link href="/settings#accounts" aria-label="Manage accounts"><Settings2 size={15} /></Link></div>
      {groups.map((group) => <div className="nav-account-list" key={group.id}>
        <h2>{group.name}</h2>{accountLinks(group.accounts)}
      </div>)}
      {ungrouped.length > 0 && <div className="nav-account-list">
        {groups.length > 0 && <h2>Ungrouped</h2>}{accountLinks(ungrouped)}
      </div>}
      {groups.length === 0 && ungrouped.length === 0 && <Link className="nav-placeholder" href="/settings#accounts">Add an account</Link>}
    </section>
    <Link className="sidebar-footer" href="/settings/import"><CircleHelp size={17} /> Import an Actual backup</Link>
  </aside>;
}
