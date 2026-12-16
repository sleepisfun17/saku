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
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";
import { AnimatedDetails } from "@/components/animated-details";

export async function generateMetadata() {
  const locale = await getServerLocale();
  return { title: getMessages(locale).forecast.title };
}

export default async function ForecastPage({ searchParams }: { searchParams: Promise<{ account?: string }> }) {
  const locale = await getServerLocale();
  const t = getMessages(locale);
  const { account: query } = await searchParams;
  const { accountGroups, forecast, settings } = accountForecast(budgetDatabase(), query);
  if (!forecast) return <>
    <PageHeader title={t.forecast.title} />
    <section className="panel"><EmptyState title={t.forecast.emptyAccounts}>
      <Link className="text-link" href="/settings#accounts">{t.nav.addAccount}</Link>
    </EmptyState></section>
  </>;

  const { account, today, cycle, balance, clearedBalance, events, plans, recurring, categoryList, linkableTransactions } = forecast;
  const { currencySymbol: symbol, currencyDecimals: decimals, dateFormat } = settings;
  const missingHolidayYear = missingPublicHolidayYear(settings, shiftDate(cycle.endDate, 1));
  const planProps = { accountId: account.id, today, symbol, decimals, categories: categoryList };

  const formatDueRange = (start: string, end: string | null) =>
    end && end !== start ? `${dayLabel(start, true, locale, dateFormat)} – ${dayLabel(end, true, locale, dateFormat)}` : dayLabel(start, true, locale, dateFormat);

  const dueStatusBadge = (start: string, end: string | null) => {
    const deadline = end ?? start;
    if (today > deadline) return <span className="pill status partial">{t.forecast.overdue}</span>;
    if (end && today >= start && today <= end) return <span className="pill status cleared">{t.forecast.dueWindow}</span>;
    if (start > cycle.endDate) return <span className="pill status uncleared">{locale === "id" ? "Siklus berikutnya" : "Next cycle"}</span>;
    return null;
  };

  const intervalLabel = (interval: "weekly" | "monthly" | "yearly" | "payday") =>
    interval === "payday" ? t.forecast.payday : interval === "weekly" ? t.forecast.weekly : interval === "yearly" ? t.forecast.yearly : t.forecast.monthly;

  const businessRuleLabel = (rule: "exact" | "previous_business_day" | "next_business_day") =>
    rule === "next_business_day" ? ` · ${t.forecast.ruleNextBusiness}` : rule === "previous_business_day" ? ` · ${t.forecast.rulePrevBusiness}` : "";

  const currentOccurrences = recurring.occurrences.filter((item) => item.dueDate <= cycle.endDate);
  const laterOccurrences = recurring.occurrences.filter((item) => item.dueDate > cycle.endDate);
  const unscheduledSchedules = recurring.schedules.filter(
    (schedule) => !recurring.occurrences.some((item) => item.scheduleId === schedule.id),
  );
  const laterRecurringCount = laterOccurrences.length + unscheduledSchedules.length;

  const currentPlans = plans.filter((plan) => plan.dueDate <= cycle.endDate);
  const laterPlans = plans.filter((plan) => plan.dueDate > cycle.endDate);

  const renderOccurrenceRow = (item: (typeof recurring.occurrences)[number]) => {
    const schedule = recurring.schedules.find(({ id }) => id === item.scheduleId);
    const badge = dueStatusBadge(item.dueDate, item.dueDateEnd);
    return (
      <tr key={`${item.scheduleId}:${item.dueDate}`}>
        <td>
          <div className="planned-date">
            <time dateTime={item.dueDate}>{formatDueRange(item.dueDate, item.dueDateEnd)}</time>
            {badge}
          </div>
        </td>
        <th scope="row">
          <div>{item.title}</div>
          {schedule && (
            <small className="ledger-note">
              {intervalLabel(schedule.interval)}
              {businessRuleLabel(schedule.businessDayRule)}
              {schedule.windowDays > 0 ? ` (+${schedule.windowDays}d)` : ""}
            </small>
          )}
        </th>
        <td className="number">{formatMoney(item.amount, symbol, decimals)}</td>
        <td>
          <div className="planned-actions">
            {schedule && <RecurringCashControl {...planProps} schedule={schedule} />}
            <ResolveRecurringCash
              occurrence={item}
              decimals={decimals}
              symbol={symbol}
              today={today}
              linkableTransactions={linkableTransactions}
            />
          </div>
        </td>
      </tr>
    );
  };

  const renderPlanRow = (plan: (typeof plans)[number]) => {
    const money = formatMoney(plan.amount, symbol, decimals);
    const badge = dueStatusBadge(plan.dueDate, plan.dueDateEnd);
    return (
      <tr key={plan.id}>
        <td>
          <div className="planned-date">
            <time dateTime={plan.dueDate}>{formatDueRange(plan.dueDate, plan.dueDateEnd)}</time>
            {badge}
          </div>
        </td>
        <th scope="row">{plan.title}</th>
        <td className="number">{money}</td>
        <td>
          <div className="planned-actions">
            <CashPlanControl {...planProps} plan={plan} />
            <RecordCashPlan
              plan={plan}
              decimals={decimals}
              symbol={symbol}
              today={today}
              money={money}
              linkableTransactions={linkableTransactions}
            />
          </div>
        </td>
      </tr>
    );
  };

  return <>
    <PageHeader title={t.forecast.title} description={t.forecast.description} />
    <div className="forecast-toolbar">
      <ForecastAccountPicker accountGroups={accountGroups} selected={account.id} />
      <div className="cycle-range"><CalendarDays size={16} />{cycleLabel(cycle.startDate, cycle.endDate, locale, dateFormat)}</div>
      <Link className="button secondary" href={`/ledger?account=${encodeURIComponent(account.id)}`}>
        {locale === "id" ? "Buka transaksi" : "Open ledger"}
      </Link>
    </div>
    {missingHolidayYear && <p className="muted">
      {locale === "id"
        ? `Tanggal hari libur tahun ${missingHolidayYear} belum dimuat. Periksa kalender di `
        : `Public holiday dates for ${missingHolidayYear} have not been loaded. Review the holiday calendar in `}
      <Link className="text-link" href="/settings">{t.nav.settings}</Link>.
    </p>}
    <CashForecast key={account.id} {...{ today, cycle, balance, clearedBalance, events, symbol, decimals }} />

    <section className="panel forecast-section">
      <header className="panel-header">
        <div>
          <h2>{t.forecast.recurringTitle}</h2>
          <p>{t.forecast.currentCycleBills}</p>
        </div>
        <div className="header-actions"><RecurringCashControl {...planProps} /></div>
      </header>
      {currentOccurrences.length ? (
        <div className="table-scroll">
          <table className="forecast-table planned-table">
            <thead><tr><th scope="col">{t.common.date}</th><th scope="col">{t.forecast.nameLabel}</th><th scope="col">{t.common.amount}</th><th scope="col" aria-label={t.ui.actions} /></tr></thead>
            <tbody>{currentOccurrences.map(renderOccurrenceRow)}</tbody>
          </table>
        </div>
      ) : (
        <EmptyState title={recurring.schedules.length ? t.forecast.noCurrentRecurring : t.forecast.emptyRecurring} />
      )}
      {laterRecurringCount > 0 && (
        <AnimatedDetails className="forecast-later" summary={<>{t.forecast.nextCycleAndPaused} ({laterRecurringCount})</>}>
          <div className="table-scroll">
            <table className="forecast-table planned-table">
              <thead><tr><th scope="col">{t.common.date}</th><th scope="col">{t.forecast.nameLabel}</th><th scope="col">{t.common.amount}</th><th scope="col" aria-label={t.ui.actions} /></tr></thead>
              <tbody>
                {laterOccurrences.map(renderOccurrenceRow)}
                {unscheduledSchedules.map((schedule) => (
                  <tr key={schedule.id}>
                    <td>
                      <div className="planned-date">
                        <span className="pill status uncleared">
                          {schedule.active ? t.forecast.noUpcoming : t.forecast.pausedStatus}
                        </span>
                      </div>
                    </td>
                    <th scope="row">
                      <div>{schedule.title}</div>
                      <small className="ledger-note">
                        {intervalLabel(schedule.interval)}
                        {businessRuleLabel(schedule.businessDayRule)}
                        {schedule.windowDays > 0 ? ` (+${schedule.windowDays}d)` : ""}
                      </small>
                    </th>
                    <td className="number">{formatMoney(schedule.amount, symbol, decimals)}</td>
                    <td><div className="planned-actions"><RecurringCashControl {...planProps} schedule={schedule} /></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </AnimatedDetails>
      )}
    </section>

    <section className="panel forecast-section">
      <header className="panel-header">
        <div>
          <h2>{t.forecast.plannedTitle}</h2>
          <p>{locale === "id" ? "Catat ke transaksi saat pembayaran terjadi." : "Record each item in the ledger when it happens."}</p>
        </div>
        <div className="header-actions"><CashPlanControl {...planProps} /></div>
      </header>
      {currentPlans.length ? (
        <div className="table-scroll">
          <table className="forecast-table planned-table">
            <thead><tr><th scope="col">{t.common.date}</th><th scope="col">{t.forecast.nameLabel}</th><th scope="col">{t.common.amount}</th><th scope="col" aria-label={t.ui.actions} /></tr></thead>
            <tbody>{currentPlans.map(renderPlanRow)}</tbody>
          </table>
        </div>
      ) : (
        <EmptyState title={plans.length ? t.forecast.noCurrentPlanned : t.forecast.emptyPlanned} />
      )}
      {laterPlans.length > 0 && (
        <AnimatedDetails className="forecast-later" summary={<>{t.forecast.laterCyclePlans} ({laterPlans.length})</>}>
          <div className="table-scroll">
            <table className="forecast-table planned-table">
              <thead><tr><th scope="col">{t.common.date}</th><th scope="col">{t.forecast.nameLabel}</th><th scope="col">{t.common.amount}</th><th scope="col" aria-label={t.ui.actions} /></tr></thead>
              <tbody>{laterPlans.map(renderPlanRow)}</tbody>
            </table>
          </div>
        </AnimatedDetails>
      )}
    </section>
  </>;
}
