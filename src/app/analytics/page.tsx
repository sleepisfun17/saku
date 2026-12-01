import Link from "next/link";
import { ArrowDownCircle, ArrowUpCircle, Wallet } from "lucide-react";
import { budgetDatabase } from "@/db";
import { budgetWorkspace } from "@/db/budget";
import { shiftDate } from "@/domain/cycleEngine";
import { formatMoney, sumMoney } from "@/domain/money";
import { CashChart } from "@/components/cash-chart";
import { cycleLabel, CycleNavigation, EmptyState, PageHeader } from "@/components/page";

export const metadata = { title: "Analytics" };

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ cycle?: string; view?: string }> }) {
  const { cycle: query, view } = await searchParams;
  const periods = ["3", "6", "12"].find((value) => view === value) ?? "6";
  const budget = budgetWorkspace(budgetDatabase(), typeof query === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(query) ? query : undefined,
    undefined, { historyLength: Number(periods) });
  const { cycle, settings: { currencySymbol: symbol, currencyDecimals: decimals } } = budget;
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
    <PageHeader title="Analytics" description="See where money came from and where it went in this pay cycle." />
    <CycleNavigation page="/analytics" cycle={cycle} activeMonth={budget.currentMonth} view={periods} />
    <section className="metrics" aria-label="Cycle report totals">
      <article className="metric"><div className="metric-icon mint"><ArrowUpCircle size={20} /></div><p>Income</p><strong className="number">{money(budget.income)}</strong></article>
      <article className="metric"><div className="metric-icon peach"><ArrowDownCircle size={20} /></div><p>Net spending</p><strong className="number">{money(budget.spent)}</strong></article>
      <article className="metric hero-metric"><div className="metric-icon"><Wallet size={19} /></div><p>Ending on-budget balance</p><strong className="number">{money(budget.onBudgetBalance)}</strong></article>
    </section>
    <section className="panel report-panel"><header className="panel-header"><div><h2>Daily cash flow</h2><p>On-budget income, spending and utang by day.</p></div></header>
      {budget.daily.length > 0 ? <CashChart {...{ data, symbol, decimals }} /> : <EmptyState title="No cash activity in this cycle" />}</section>
    <section className="panel report-panel"><header className="panel-header"><div><h2>Spending by category</h2><p>Expenses less category refunds.</p></div></header>
      {spending.length === 0 ? <EmptyState title="No net category spending in this cycle" /> : <ul className="category-report">
        {spending.map(({ category, amount }) => <li key={category.id}><span>{category.name}</span><strong className="number">{money(amount)}</strong>
            <span className="category-meter" role="meter" aria-label={`${category.name} spending relative to the highest category`}
              aria-valuemin={0} aria-valuemax={highestSpending} aria-valuenow={amount} aria-valuetext={money(amount)}>
              <span className="category-meter-fill" aria-hidden="true" style={{ inlineSize: `${(amount / highestSpending) * 100}%` }} />
            </span>
          </li>)}
      </ul>}
    </section>
    <section className="panel report-panel"><header className="panel-header"><div><h2>Pay cycle trends</h2>
      <p>Compare the selected cycle and the cycles leading up to it.</p></div>
      <nav aria-label="Report range" className="budget-view-switch">{[3, 6, 12].map((count) =>
        <Link key={count} className="button" aria-current={periods === String(count) ? "page" : undefined}
          href={`/analytics?cycle=${cycle.nominalMonth}&view=${count}`}>{count} cycles</Link>)}</nav>
    </header>
      <CashChart label="Income, spending and Utang across pay cycles" data={history.map(({ cycle: period, income, spent, utang }) =>
        ({ date: period.startDate, income, spending: spent, utang }))} {...{ symbol, decimals }} />
      <div className="table-scroll"><table className="forecast-table">
        <thead><tr><th scope="col">Pay cycle</th><th scope="col">Income</th><th scope="col">Net spending</th>
          <th scope="col">Income less spending</th><th scope="col">Utang cash flow</th><th scope="col">Ending on-budget balance</th></tr></thead>
        <tbody>{history.map(({ cycle: period, income, spent, utang, onBudgetBalance }) => <tr key={period.id}>
          <th scope="row"><Link className="text-link" href={`/analytics?cycle=${period.nominalMonth}&view=${periods}`}>{cycleLabel(period.startDate, period.endDate)}</Link></th>
          <td className="number">{money(income)}</td><td className="number">{money(spent)}</td>
          <td className="number">{money(sumMoney([income, -spent]))}</td><td className="number">{money(utang)}</td>
          <td className="number">{money(onBudgetBalance)}</td>
        </tr>)}</tbody>
      </table></div>
    </section>
  </>;
}
