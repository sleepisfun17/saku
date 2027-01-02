import Link from "next/link";
import { ArrowDownCircle, ArrowLeftRight, ArrowUpCircle, Wallet } from "lucide-react";
import { shiftDate } from "@/domain/cycleEngine";
import { formatMoney, sumMoney } from "@/domain/money";
import { AnalyticsDailyChart } from "@/components/analytics-daily-chart";
import { CashChart } from "@/components/cash-chart";
import { AnalyticsPeriodSwitch, CategorySpendingList } from "@/components/analytics-motion";
import { RollingMoney } from "@/components/motion";
import { cycleLabel, CycleNavigation, EmptyState, PageHeader } from "@/components/page";
import { getMessages } from "@/i18n";
import { format } from "@/i18n/errors";
import { getServerLocale } from "@/i18n/server";
import { dateLocaleTag } from "@/i18n";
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
  const netFlow = sumMoney([budget.income, -budget.spent]);
  const savingsRate = budget.income > 0
    ? new Intl.NumberFormat(dateLocaleTag(locale), { style: "percent", maximumFractionDigits: 1 }).format(netFlow / budget.income)
    : null;
  const daily = new Map(budget.daily.map((entry) => [entry.date, entry]));
  const dailyPoints: typeof budget.daily = [];
  for (let date = cycle.startDate; date <= cycle.endDate; date = shiftDate(date, 1)) {
    dailyPoints.push(daily.get(date) ?? { date, income: 0, spending: 0, utang: 0, cashChange: 0 });
  }
  let cumulativeSpending = 0;
  const data = dailyPoints.map((point, index) => {
    cumulativeSpending = sumMoney([cumulativeSpending, point.spending]);
    const elapsed = BigInt(index + 1);
    const duration = BigInt(dailyPoints.length);
    const pacingTarget = duration > 0n ? Number((BigInt(budget.budgeted) * elapsed) / duration) : 0;
    return { ...point, cumulativeSpending, pacingTarget, budgetTotal: budget.budgeted };
  });
  const spending = budget.rows.map((row) => ({
    row,
    amount: budget.spendingByCategory.get(row.categoryId) ?? 0,
  })).filter(({ row, amount }) => amount > 0 || row.budgeted > 0)
    .sort((a, b) => b.amount - a.amount || a.row.category.name.localeCompare(b.row.category.name, locale));
  const groupedSpending = [
    ...budget.groups.map((group) => ({
      id: group.id,
      name: group.name,
      entries: spending.filter(({ row }) => row.category.groupId === group.id),
    })).filter(({ entries }) => entries.length > 0),
    {
      id: "ungrouped",
      name: t.nav.ungrouped,
      entries: spending.filter(({ row }) => !budget.groups.some((group) => group.id === row.category.groupId)),
    },
  ].filter(({ entries }) => entries.length > 0);
  const activityBack = `/analytics?cycle=${encodeURIComponent(cycle.nominalMonth)}&view=${periods}`;
  const percentage = (value: number) => new Intl.NumberFormat(dateLocaleTag(locale), { style: "percent", maximumFractionDigits: 0 }).format(value);
  const categoryGroups = groupedSpending.map(({ id, name, entries }) => ({
    id,
    name,
    items: entries.map(({ row, amount }) => {
      const query = new URLSearchParams({ cycle: cycle.nominalMonth, category: row.categoryId, back: activityBack });
      // With nothing assigned, compare with the money carried over; with nothing left, the bar is full.
      const base = row.budgeted > 0 ? row.budgeted : amount + row.available;
      const usedPct = amount <= 0 ? 0 : row.available <= 0 ? 100 : Math.min(100, Math.round((amount / base) * 100));
      const status = row.available < 0
        ? { label: t.analytics.overAvailable, kind: "over" as const }
        : row.available === 0 && (row.budgeted > 0 || amount > 0)
          ? { label: t.analytics.usedUp, kind: "used" as const }
          : undefined;
      return {
        id: row.categoryId,
        name: row.category.name,
        amount,
        formatted: money(amount),
        allocation: `${t.analytics.spending}: ${money(amount)} / ${money(row.budgeted)} ${t.analytics.allocated}`,
        available: `${t.analytics.availableAmount}: ${money(row.available)}`,
        share: `${percentage(budget.spent > 0 ? amount / budget.spent : 0)} ${t.analytics.ofSpending}`,
        usedPct,
        status,
        href: `/budget/activity?${query}`,
      };
    }),
  }));
  const history = budget.history.slice(-Number(periods));
  const average = (values: number[]) => {
    if (values.length === 0) return 0;
    const total = BigInt(sumMoney(values));
    const divisor = BigInt(values.length);
    const magnitude = total < 0n ? -total : total;
    const rounded = (magnitude + divisor / 2n) / divisor;
    return Number(total < 0n ? -rounded : rounded);
  };
  const averageIncome = average(history.map(({ income }) => income));
  const averageSpending = average(history.map(({ spent }) => spent));
  const averageNetFlow = average(history.map(({ income, spent }) => sumMoney([income, -spent])));
  const historyTickLabels = Object.fromEntries(history.map(({ cycle: period }) => [
    period.startDate, cycleLabel(period.startDate, period.endDate, locale, dateFormat),
  ]));
  return <>
    <PageHeader title={t.analytics.title} description={t.analytics.description} />
    <CycleNavigation page="/analytics" cycle={cycle} activeMonth={budget.currentMonth} view={periods} navigation={budget.navigation} locale={locale} dateFormat={dateFormat} />
    <section className="metrics analytics-metrics" aria-label={t.analytics.title}>
      <article className="metric"><div className="metric-icon mint"><ArrowUpCircle size={20} /></div><p>{t.analytics.income}</p><strong><RollingMoney amount={budget.income} symbol={symbol} decimals={decimals} /></strong></article>
      <article className="metric"><div className="metric-icon peach"><ArrowDownCircle size={20} /></div><p>{t.analytics.spending}</p><strong><RollingMoney amount={budget.spent} symbol={symbol} decimals={decimals} /></strong></article>
      <article className="metric"><div className="metric-icon lavender"><ArrowLeftRight size={19} /></div><p>{t.analytics.netFlow}</p><strong className={netFlow < 0 ? "color-negative" : "color-positive"}><RollingMoney amount={netFlow} symbol={symbol} decimals={decimals} /></strong>
        <small>{savingsRate ? `${t.analytics.savingsRate}: ${savingsRate}` : t.analytics.savingsRateUnavailable}</small></article>
      <article className="metric hero-metric"><div className="metric-icon"><Wallet size={19} /></div><p>{t.analytics.endingBalance}</p><strong><RollingMoney amount={budget.onBudgetBalance} symbol={symbol} decimals={decimals} /></strong></article>
    </section>
    <section className="panel report-panel"><header className="panel-header"><div><h2>{t.analytics.dailyTitle}</h2><p>{t.analytics.dailySubtitle}</p></div></header>
      {budget.daily.length > 0 ? <AnalyticsDailyChart {...{ data, symbol, decimals }} /> : <EmptyState title={t.analytics.dailyEmpty} />}</section>
    <section className="panel report-panel"><header className="panel-header"><div><h2>{t.analytics.categoryTitle}</h2><p>{t.analytics.categorySubtitle}</p></div></header>
      {categoryGroups.length === 0 ? <EmptyState title={t.analytics.categoryEmpty} /> : (
        <CategorySpendingList
          cycleKey={String(cycle.id)}
          groups={categoryGroups}
        />
      )}
    </section>
    <section className="panel report-panel"><header className="panel-header"><div><h2>{t.analytics.cycleTitle}</h2>
      <p>{t.analytics.cycleSubtitle}</p></div>
      <AnalyticsPeriodSwitch label={t.analytics.cycleTitle} nominalMonth={cycle.nominalMonth} periods={periods} unit={t.budget.cyclesUnit} />
    </header>
      <CashChart label={t.analytics.cycleTitle} tickLabels={historyTickLabels} data={history.map(({ cycle: period, income, spent, utang }) =>
        ({ date: period.startDate, income, spending: spent, utang }))} {...{ symbol, decimals }} />
      <div className="analytics-cycle-averages" aria-label={t.analytics.cycleAverages}>
        <div className="analytics-cycle-averages-heading"><h3>{t.analytics.cycleAverages}</h3>
          <p className="muted">{format(t.analytics.averageSubtitle, { count: history.length })}</p></div>
        <dl>
          <div><dt>{t.analytics.income}</dt><dd className="number">{money(averageIncome)}</dd></div>
          <div><dt>{t.analytics.spending}</dt><dd className="number">{money(averageSpending)}</dd></div>
          <div><dt>{t.analytics.netFlow}</dt><dd className={`number ${averageNetFlow < 0 ? "color-negative" : "color-positive"}`}>{money(averageNetFlow)}</dd></div>
        </dl>
      </div>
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
