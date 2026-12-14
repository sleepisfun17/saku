import Link from "next/link";
import { ArrowDownCircle, ArrowUpCircle, Wallet } from "lucide-react";
import { shiftDate } from "@/domain/cycleEngine";
import { formatMoney, sumMoney } from "@/domain/money";
import { CashChart } from "@/components/cash-chart";
import { AnalyticsPeriodSwitch, CategorySpendingList } from "@/components/analytics-motion";
import { RollingMoney } from "@/components/motion";
import { cycleLabel, CycleNavigation, EmptyState, PageHeader } from "@/components/page";
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";
import { budgetForPage, budgetMonth } from "../budget-query";

export async function generateMetadata() {
  const locale = await getServerLocale();
  return { title: getMessages(locale).analytics.title };
}

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ cycle?: string; view?: string }> }) {
  const locale = await getServerLocale();
  const t = getMessages(locale);
  const { cycle: query, view } = await searchParams;
  const periods = ["3", "6", "12"].find((value) => view === value) ?? "6";
  const budget = budgetForPage(budgetMonth(query), { historyLength: Number(periods) });
  const { cycle, settings: { currencySymbol: symbol, currencyDecimals: decimals, dateFormat } } = budget;
  const money = (amount: number) => formatMoney(amount, symbol, decimals);
  const daily = new Map(budget.daily.map((entry) => [entry.date, entry]));
  const data: typeof budget.daily = [];
  for (let date = cycle.startDate; date <= cycle.endDate; date = shiftDate(date, 1)) {
    data.push(daily.get(date) ?? { date, income: 0, spending: 0, utang: 0, cashChange: 0 });
  }
  const spending = budget.rows.map(({ category }) => ({ category, amount: budget.spendingByCategory.get(category.id) ?? 0 }))
    .filter(({ amount }) => amount > 0).sort((a, b) => b.amount - a.amount);
  const highestSpending = spending[0]?.amount ?? 0;
  const history = budget.history.slice(-Number(periods));
  return <>
    <PageHeader title={t.analytics.title} description={t.analytics.description} />
    <CycleNavigation page="/analytics" cycle={cycle} activeMonth={budget.currentMonth} view={periods} navigation={budget.navigation} locale={locale} dateFormat={dateFormat} />
    <section className="metrics" aria-label={t.analytics.title}>
      <article className="metric"><div className="metric-icon mint"><ArrowUpCircle size={20} /></div><p>{t.analytics.income}</p><strong><RollingMoney amount={budget.income} symbol={symbol} decimals={decimals} /></strong></article>
      <article className="metric"><div className="metric-icon peach"><ArrowDownCircle size={20} /></div><p>{t.analytics.spending}</p><strong><RollingMoney amount={budget.spent} symbol={symbol} decimals={decimals} /></strong></article>
      <article className="metric hero-metric"><div className="metric-icon"><Wallet size={19} /></div><p>{t.analytics.endingBalance}</p><strong><RollingMoney amount={budget.onBudgetBalance} symbol={symbol} decimals={decimals} /></strong></article>
    </section>
    <section className="panel report-panel"><header className="panel-header"><div><h2>{t.analytics.dailyTitle}</h2><p>{t.analytics.dailySubtitle}</p></div></header>
      {budget.daily.length > 0 ? <CashChart {...{ data, symbol, decimals }} /> : <EmptyState title={t.analytics.categoryEmpty} />}</section>
    <section className="panel report-panel"><header className="panel-header"><div><h2>{t.analytics.categoryTitle}</h2><p>{locale === "id" ? "Pengeluaran dikurangi pengembalian dana." : "Expenses less category refunds."}</p></div></header>
      {spending.length === 0 ? <EmptyState title={t.analytics.categoryEmpty} /> : (
        <CategorySpendingList
          cycleKey={String(cycle.id)}
          highestSpending={highestSpending}
          items={spending.map(({ category, amount }) => ({ id: category.id, name: category.name, amount, formatted: money(amount) }))}
        />
      )}
    </section>
    <section className="panel report-panel"><header className="panel-header"><div><h2>{t.analytics.cycleTitle}</h2>
      <p>{t.analytics.cycleSubtitle}</p></div>
      <AnalyticsPeriodSwitch label={t.analytics.cycleTitle} nominalMonth={cycle.nominalMonth} periods={periods} unit={t.budget.cyclesUnit} />
    </header>
      <CashChart label={t.analytics.cycleTitle} data={history.map(({ cycle: period, income, spent, utang }) =>
        ({ date: period.startDate, income, spending: spent, utang }))} {...{ symbol, decimals }} />
      <div className="table-scroll"><table className="forecast-table">
        <thead><tr><th scope="col">{t.budget.payCycleView}</th><th scope="col">{t.analytics.income}</th><th scope="col">{t.analytics.spending}</th>
          <th scope="col">{t.analytics.netFlow}</th><th scope="col">{t.analytics.loanFlow}</th><th scope="col">{t.analytics.endingBalance}</th></tr></thead>
        <tbody>{history.map(({ cycle: period, income, spent, utang, onBudgetBalance }) => <tr key={period.id}>
          <th scope="row"><Link className="text-link" href={`/analytics?cycle=${period.nominalMonth}&view=${periods}`}>{cycleLabel(period.startDate, period.endDate, locale, dateFormat)}</Link></th>
          <td className="number">{money(income)}</td><td className="number">{money(spent)}</td>
          <td className="number">{money(sumMoney([income, -spent]))}</td><td className="number">{money(utang)}</td>
          <td className="number">{money(onBudgetBalance)}</td>
        </tr>)}</tbody>
      </table></div>
    </section>
  </>;
}
