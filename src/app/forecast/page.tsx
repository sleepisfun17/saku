import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { budgetDatabase } from "@/db";
import { accountForecast } from "@/db/cashForecast";
import { CashForecast } from "@/components/cash-forecast";
import { CashPlanControl, ForecastAccountPicker, RecordCashPlan, RecurringCashControl, ResolveRecurringCash } from "@/components/forecast-controls";
import { cycleLabel, dayLabel, EmptyState, PageHeader } from "@/components/page";
import { formatMoney } from "@/domain/money";
import { shiftDate } from "@/domain/cycleEngine";
import { missingPublicHolidayYear } from "@/domain/publicHolidays";

export const metadata = { title: "Forecast" };

export default async function ForecastPage({ searchParams }: { searchParams: Promise<{ account?: string }> }) {
  const { account: query } = await searchParams;
  const { accountGroups, forecast, settings } = accountForecast(budgetDatabase(), query);
  if (!forecast) return <>
    <PageHeader title="Forecast" />
    <section className="panel"><EmptyState title="Add an account to see a forecast">
      <Link className="text-link" href="/settings#accounts">Set up an account</Link>
    </EmptyState></section>
  </>;

  const { account, today, cycle, balance, clearedBalance, events, plans, recurring, categoryList } = forecast;
  const { currencySymbol: symbol, currencyDecimals: decimals } = settings;
  const missingHolidayYear = missingPublicHolidayYear(settings, shiftDate(cycle.endDate, 1));
  const planProps = { accountId: account.id, today, decimals, categories: categoryList };
  return <>
    <PageHeader title="Forecast" description="Check today’s balance and plan around upcoming payments." actions={<div className="header-actions">
      <RecurringCashControl {...planProps} /><CashPlanControl {...planProps} /></div>} />
    <div className="forecast-toolbar">
      <ForecastAccountPicker accountGroups={accountGroups} selected={account.id} />
      <div className="cycle-range"><CalendarDays size={16} />{cycleLabel(cycle.startDate, cycle.endDate)}</div>
      <Link className="button secondary" href={`/ledger?account=${encodeURIComponent(account.id)}`}>Open ledger</Link>
    </div>
    {missingHolidayYear && <p className="muted">Public holiday dates for {missingHolidayYear} have not been loaded. Review the holiday calendar in <Link className="text-link" href="/settings">Settings</Link>.</p>}
    <CashForecast key={account.id} {...{ today, cycle, balance, clearedBalance, events, symbol, decimals }} />
    {recurring.schedules.length > 0 && <section className="panel forecast-section"><header className="panel-header"><div><h2>Recurring payments and income</h2>
      <p>See overdue items and upcoming occurrences through the next cycle.</p></div></header>
      <ul className="settings-list">{recurring.schedules.map((schedule) => <li key={schedule.id}>
        <span>{schedule.title} · {schedule.interval === "payday" ? "Each payday" : schedule.interval}{!schedule.active && " · Paused"}</span>
        <RecurringCashControl {...planProps} schedule={schedule} />
      </li>)}</ul>
      {recurring.occurrences.length ? <div className="table-scroll"><table className="forecast-table">
        <thead><tr><th scope="col">Due</th><th scope="col">Name</th><th scope="col">Amount</th><th scope="col" aria-label="Actions" /></tr></thead>
        <tbody>{recurring.occurrences.map((item) => <tr key={`${item.scheduleId}:${item.dueDate}`}>
          <td><time dateTime={item.dueDate}>{dayLabel(item.dueDate, true)}</time>
            {item.dueDate < today && <span className="pill status partial">Overdue</span>}
            {item.dueDate > cycle.endDate && <span className="pill status uncleared">Next cycle</span>}</td>
          <th scope="row">{item.title}</th><td className="number">{formatMoney(item.amount, symbol, decimals)}</td>
          <td><ResolveRecurringCash occurrence={item} today={today} /></td>
        </tr>)}</tbody>
      </table></div> : <EmptyState title="No recurring payments or income due through the next cycle" />}
    </section>}
    <section className="panel forecast-section"><header className="panel-header"><div><h2>Scheduled payments and income</h2>
      <p>Record each item in the ledger when it happens.</p></div></header>
      {plans.length ? <div className="table-scroll"><table className="forecast-table planned-table">
        <thead><tr><th scope="col">Due</th><th scope="col">Name</th><th scope="col">Amount</th><th scope="col" aria-label="Actions" /></tr></thead>
        <tbody>{plans.map((plan) => {
          const money = formatMoney(plan.amount, symbol, decimals);
          return <tr key={plan.id}>
            <td><time dateTime={plan.dueDate}>{dayLabel(plan.dueDate, true)}</time>
              {plan.dueDate < today && <span className="pill status partial">Overdue</span>}
              {plan.dueDate > cycle.endDate && <span className="pill status uncleared">Later cycle</span>}
            </td>
            <th scope="row">{plan.title}</th><td className="number">{money}</td>
            <td><div className="planned-actions"><CashPlanControl {...planProps} plan={plan} /><RecordCashPlan plan={plan} today={today} money={money} /></div></td>
          </tr>;
        })}</tbody>
      </table></div> : <EmptyState title="No scheduled items for this account" />}
    </section>
  </>;
}
