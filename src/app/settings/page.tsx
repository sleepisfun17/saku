import Link from "next/link";
import { FileUp } from "lucide-react";
import { budgetDatabase, readSettings } from "@/db";
import { sidebarAccountLayout } from "@/db/accountSidebar";
import { accountsWithActivity } from "@/db/accounts";
import { ledgerAccounts, ledgerPayeesAndCategories } from "@/db/ledger";
import { contacts, payeeRules, utangAccountLinks } from "@/db/schema";
import { currencyScaleLocked } from "@/db/settings";
import { EmptyState, PageHeader } from "@/components/page";
import { AddAccount, CycleSettingsFields, EditAccount, PayeeRuleForm } from "@/components/settings-controls";
import { TrackAccount } from "@/components/utang-controls";
import { AccountOrganizer } from "@/components/account-organizer";
import { ResetBudget } from "@/components/reset-budget";
import { DesktopBudget } from "@/components/desktop-budget";
import { UpdateCheck } from "@/components/update-check";
import { readCurrentVersion } from "@/db/updates";
import { localDate } from "@/domain/cycleEngine";
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";

export async function generateMetadata() {
  const locale = await getServerLocale();
  return { title: getMessages(locale).settings.title };
}

export default async function SettingsPage() {
  const locale = await getServerLocale();
  const t = getMessages(locale);
  const accountLabels = locale === "id"
    ? { cash: "Tunai", checking: "Rekening", e_wallet: "Dompet digital", credit_card: "Kartu kredit", savings: "Tabungan", investment: "Investasi", other: "Lainnya" }
    : { cash: "Cash", checking: "Checking", e_wallet: "E-wallet", credit_card: "Credit card", savings: "Savings", investment: "Investment", other: "Other" };
  const database = budgetDatabase();
  const { db } = database;
  const settings = readSettings(database);
  const accounts = ledgerAccounts(database);
  const { payees, categories } = ledgerPayeesAndCategories(database);
  const people = db.select().from(contacts).orderBy(contacts.name).all();
  const loanLinks = new Map(db.select().from(utangAccountLinks).all().map((link) => [link.accountId, link]));
  const selectablePayees = payees.filter(({ transferAccountId }) => !transferAccountId);
  const rules = db.select().from(payeeRules).all();
  const activeAccounts = accountsWithActivity(database);
  const scaleLocked = currencyScaleLocked(database);
  return <>
    <PageHeader title={t.settings.title} description={t.settings.description}
      actions={<div className="header-actions"><Link href="/settings/backup" className="button secondary">{t.settings.backupLink}</Link>
        <Link href="/settings/import" className="button secondary"><FileUp size={17} /> {t.settings.importLink}</Link></div>} />
    <div className="settings-stack">
      <section className="panel" aria-labelledby="cycle-settings"><header className="panel-header"><div><h2 id="cycle-settings">{t.settings.cycleTitle}</h2></div></header>
        <CycleSettingsFields {...{ settings, scaleLocked }} /></section>
      <section className="panel" id="accounts" aria-labelledby="account-settings"><header className="panel-header"><div><h2 id="account-settings">{t.settings.accountsTitle}</h2><p>{locale === "id" ? "Saldo akun anggaran mendanai amplop Anda." : "On-budget balances fund your envelopes."}</p></div>
        <div className="header-actions"><AccountOrganizer layout={sidebarAccountLayout(database, accounts)} /><AddAccount today={localDate(settings.timeZone)} /></div></header>
        {!accounts.length ? <EmptyState title={t.forecast.emptyAccounts} /> : <ul className="settings-list">{accounts.map((account) => <li key={account.id}>
          <Link className="text-link" href={`/ledger?account=${encodeURIComponent(account.id)}`}>{account.name}</Link>
          <div className="account-settings-meta">
            <span>{accountLabels[account.type]} · {account.onBudget ? t.settings.onBudget : t.settings.offBudget}{account.closed ? (locale === "id" ? " · Ditutup" : " · Closed") : ""}</span>
            <EditAccount account={{ id: account.id, name: account.name, type: account.type, onBudget: account.onBudget, closed: account.closed, backupAccountId: account.backupAccountId }}
              accountList={accounts.map(({ id, name, type, onBudget, closed }) => ({ id, name, type, onBudget, closed }))}
              scopeLocked={activeAccounts.has(account.id)} />
            <TrackAccount account={account} contacts={people} linked={loanLinks.get(account.id)} symbol={settings.currencySymbol} decimals={settings.currencyDecimals} />
          </div>
        </li>)}</ul>}
      </section>
      <section className="panel" aria-labelledby="rules-settings"><header className="panel-header"><div><h2 id="rules-settings">{t.settings.payeeRulesTitle}</h2></div></header>
        {rules.length > 0 && <ul className="settings-list">{rules.map((rule) => <li key={rule.payeeId}>
          <strong>{payees.find(({ id }) => id === rule.payeeId)?.name}</strong><span>{categories.find(({ id }) => id === rule.categoryId)?.name}</span>
        </li>)}</ul>}
        {selectablePayees.length && categories.length ? <PayeeRuleForm payees={selectablePayees} categories={categories} rules={rules} /> : <EmptyState title={locale === "id" ? "Tambahkan penerima dan kategori terlebih dahulu." : "Add a payee and a category to create a rule"} />}
      </section>
      <DesktopBudget />
      <ResetBudget locale={locale} />
      <UpdateCheck currentVersion={readCurrentVersion()} locale={locale} />
    </div>
  </>;
}
