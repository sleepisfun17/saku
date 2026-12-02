import Link from "next/link";
import { FileUp } from "lucide-react";
import { budgetDatabase, readSettings } from "@/db";
import { sidebarAccountLayout } from "@/db/accountSidebar";
import { ledgerAccounts, ledgerPayeesAndCategories } from "@/db/ledger";
import { contacts, payeeRules, utangAccountLinks } from "@/db/schema";
import { currencyScaleLocked } from "@/db/settings";
import { EmptyState, PageHeader } from "@/components/page";
import { AddAccount, CycleSettingsFields, PayeeRuleForm } from "@/components/settings-controls";
import { TrackAccount } from "@/components/utang-controls";
import { AccountOrganizer } from "@/components/account-organizer";
import { localDate } from "@/domain/cycleEngine";

export const metadata = { title: "Settings" };
const accountLabels = { cash: "Cash", checking: "Checking", e_wallet: "E-wallet", credit_card: "Credit card", savings: "Savings", investment: "Investment", other: "Other" };

export default function SettingsPage() {
  const database = budgetDatabase();
  const { db } = database;
  const settings = readSettings(database);
  const accounts = ledgerAccounts(database);
  const { payees, categories } = ledgerPayeesAndCategories(database);
  const people = db.select().from(contacts).orderBy(contacts.name).all();
  const loanLinks = new Map(db.select().from(utangAccountLinks).all().map((link) => [link.accountId, link]));
  const selectablePayees = payees.filter(({ transferAccountId }) => !transferAccountId);
  const rules = db.select().from(payeeRules).all();
  const scaleLocked = currencyScaleLocked(database);
  return <>
    <PageHeader title="Settings" description="Configure payday, currency, accounts, and payee rules."
      actions={<div className="header-actions"><Link href="/settings/backup" className="button secondary">Budget backups</Link>
        <Link href="/settings/import" className="button secondary"><FileUp size={17} /> Import Actual backup</Link></div>} />
    <div className="settings-stack">
      <section className="panel" aria-labelledby="cycle-settings"><header className="panel-header"><div><h2 id="cycle-settings">Pay cycles and currency</h2><p>Choose when a payday change takes effect.</p></div></header>
        <CycleSettingsFields {...{ settings, scaleLocked }} /></section>
      <section className="panel" id="accounts" aria-labelledby="account-settings"><header className="panel-header"><div><h2 id="account-settings">Accounts</h2><p>On-budget balances fund your envelopes.</p></div>
        <div className="header-actions"><AccountOrganizer layout={sidebarAccountLayout(database, accounts)} /><AddAccount today={localDate(settings.timeZone)} /></div></header>
        {!accounts.length ? <EmptyState title="No accounts yet" /> : <ul className="settings-list">{accounts.map((account) => <li key={account.id}>
          <Link className="text-link" href={`/ledger?account=${encodeURIComponent(account.id)}`}>{account.name}</Link>
          <div className="account-settings-meta">
            <span>{accountLabels[account.type]} · {account.onBudget ? "On budget" : "Off budget"}{account.closed ? " · Closed" : ""}</span>
            <TrackAccount account={account} contacts={people} linked={loanLinks.get(account.id)} symbol={settings.currencySymbol} decimals={settings.currencyDecimals} />
          </div>
        </li>)}</ul>}
      </section>
      <section className="panel" aria-labelledby="rules-settings"><header className="panel-header"><div><h2 id="rules-settings">Payee rules</h2><p>Choose a category to assign when a transaction uses an existing payee.</p></div></header>
        {rules.length > 0 && <ul className="settings-list">{rules.map((rule) => <li key={rule.payeeId}>
          <strong>{payees.find(({ id }) => id === rule.payeeId)?.name}</strong><span>{categories.find(({ id }) => id === rule.categoryId)?.name}</span>
        </li>)}</ul>}
        {selectablePayees.length && categories.length ? <PayeeRuleForm payees={selectablePayees} categories={categories} /> : <EmptyState title="Add a payee and a category to create a rule" />}
      </section>
    </div>
  </>;
}
