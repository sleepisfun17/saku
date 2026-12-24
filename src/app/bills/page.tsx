import Link from "next/link";
import { Plus } from "lucide-react";
import { Bills } from "@/components/bills";
import { CashPlanControl, RecurringCashControl } from "@/components/forecast-controls";
import { EmptyState, PageHeader } from "@/components/page";
import { budgetDatabase } from "@/db";
import { billsWorkspace } from "@/db/bills";
import { brandLogo } from "@/domain/brandLogos";
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";

export async function generateMetadata() {
  return { title: getMessages(await getServerLocale()).bills.title };
}

export default async function BillsPage() {
  const t = getMessages(await getServerLocale());
  const { settings: { currencySymbol: symbol, currencyDecimals: decimals }, accountGroups, ...workspace } = billsWorkspace(budgetDatabase());
  const { bills, plans, schedules, linkable, paydays, today, firstMonth, lastMonth, categoryList } = workspace;
  const account = accountGroups[0]?.accounts[0];
  if (!account) return <>
    <PageHeader title={t.bills.title} description={t.bills.description} />
    <section className="panel"><EmptyState title={t.forecast.emptyAccounts}>
      <Link className="text-link" href="/settings#accounts">{t.nav.addAccount}</Link>
    </EmptyState></section>
  </>;

  const logos = Object.fromEntries([...new Set(bills.map(({ title }) => title))].flatMap((title) => {
    const logo = brandLogo(title);
    return logo ? [[title, logo]] : [];
  }));
  const add = { accountId: account.id, accountGroups, today, symbol, decimals, categories: categoryList };
  return <>
    <PageHeader title={t.bills.title} description={t.bills.description} actions={<>
      <CashPlanControl {...add} className="button secondary" trigger={<><Plus size={16} /> {t.bills.addOneOff}</>} />
      <RecurringCashControl {...add} className="button primary" trigger={<><Plus size={16} /> {t.bills.addRepeating}</>} />
    </>} />
    {!bills.length && <section className="panel bills-start"><EmptyState title={t.bills.emptyTitle}>{t.bills.emptyHint}</EmptyState></section>}
    <Bills {...{ bills, plans, schedules, linkable, paydays, today, firstMonth, lastMonth, categoryList, logos, symbol, decimals }} />
  </>;
}
