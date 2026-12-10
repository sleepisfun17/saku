import Link from "next/link";
import { ArrowDownCircle, CalendarCheck2, CalendarDays, CalendarRange, Columns3, Layers3, Wallet } from "lucide-react";
import { defaultComparisonCount, maxComparisonCount, type CycleAlignment } from "@/db/budget";
import { formatMoney, sumMoney } from "@/domain/money";
import { AllocationCell, BudgetCreation, BudgetShortcuts, EditCategory, MultiCycleControls } from "@/components/budget-controls";
import { BudgetActivityLink } from "@/components/budget-activity-link";
import { CalendarBudget } from "@/components/calendar-budget";
import { MultiCycleBudget } from "@/components/multi-cycle-budget";
import { cycleLabel, CycleNavigation, dayLabel, EmptyState, monthLabel, PageHeader } from "@/components/page";
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";
import { SetupChecklist } from "@/components/setup-checklist";
import { budgetDatabase } from "@/db";
import { setupProgress } from "@/db/setup";
import { HelpTip } from "@/components/help-tip";
import { budgetForPage, budgetMonth } from "./budget-query";

const comparisonCounts = Array.from({ length: maxComparisonCount - 1 }, (_, index) => String(index + 2));
const comparisonRanges: CycleAlignment[] = ["ending", "centered", "starting"];

export async function generateMetadata() {
  const locale = await getServerLocale();
  return { title: `Saku · ${getMessages(locale).nav.brandSubtitle}` };
}

export default async function BudgetPage({ searchParams }: { searchParams: Promise<{ cycle?: string; view?: string; cycles?: string; range?: string }> }) {
  const locale = await getServerLocale();
  const t = getMessages(locale);
  const rollovers = { carry_over: t.budget.carryOver, reset_zero: t.budget.resetZero, sweep_to_category: t.budget.sweepTo } as const;
  const { cycle: query, view, cycles, range } = await searchParams;
  const multiView = view === "multi" || view === "multi-calendar" ? view : undefined;
  const monthly = view === "calendar" || view === "multi-calendar";
  const budgetView = multiView ?? (monthly ? "calendar" : undefined);
  const selectedMonth = budgetMonth(query);
  const cycleCount = comparisonCounts.find((count) => count === cycles);
  const comparisonCount = cycleCount ?? String(defaultComparisonCount);
  const cycleRange = comparisonRanges.find((value) => value === range);
  const comparisonRange = cycleRange ?? "ending";
  const budget = budgetForPage(selectedMonth, {
    visibleCycleCount: multiView ? Number(comparisonCount) : 1, cycleAlignment: comparisonRange, includeCalendar: monthly,
  });
  const setup = setupProgress(budgetDatabase());
  const { rows, groups, cycle, calendar, settings: { currencySymbol: symbol, currencyDecimals: decimals, dateFormat } } = budget;
  const summary = calendar ?? budget;
  const money = (amount: number) => formatMoney(amount, symbol, decimals);
  const viewLink = (nextView?: typeof budgetView) => {
    const parameters = new URLSearchParams();
    if (selectedMonth) parameters.set("cycle", selectedMonth);
    if (nextView) parameters.set("view", nextView);
    if (cycleCount) parameters.set("cycles", cycleCount);
    if (cycleRange) parameters.set("range", cycleRange);
    return parameters.size ? `/?${parameters}` : "/";
  };
  const budgetHref = viewLink(budgetView);
  const rangeVerb = (alignment: CycleAlignment) => {
    if (locale === "id") {
      return alignment === "ending" ? "Berakhir di" : alignment === "centered" ? "Berpusat di" : "Mulai dari";
    }
    return alignment === "ending" ? "End at" : alignment === "centered" ? "Center on" : "Start at";
  };
  return <>
    <PageHeader title={t.nav.budget} description={t.budget.description}
      actions={calendar ? undefined : <>{rows.length > 0 && <><BudgetShortcuts cycleId={cycle.id} /><HelpTip topic="shortcuts" /></>}<BudgetCreation groups={groups} /></>} />
    {!setup.complete && !setup.dismissed && <SetupChecklist steps={setup.steps} groups={groups} />}
    <div className="budget-toolbar">
      <CycleNavigation page="/" cycle={calendar ?? cycle} activeMonth={calendar ? budget.today.slice(0, 7) : budget.currentMonth}
        view={budgetView} period={monthly ? "month" : "cycle"} navigation={budget.navigation} locale={locale} dateFormat={dateFormat} {...{ cycleCount, cycleRange }} />
      <nav className="budget-view-switch" aria-label={t.nav.budget}>
        <Link href={viewLink()} className="button" aria-current={!budgetView ? "page" : undefined}><CalendarDays size={16} /> {t.budget.payCycleView}</Link>
        <Link href={viewLink("multi")} className="button" aria-current={budgetView === "multi" ? "page" : undefined}><Columns3 size={16} /> {t.budget.multiCycleView}</Link>
        <Link href={viewLink("calendar")} className="button" aria-current={budgetView === "calendar" ? "page" : undefined}><CalendarRange size={16} /> {t.budget.calendarView}</Link>
        <Link href={viewLink("multi-calendar")} className="button" aria-current={budgetView === "multi-calendar" ? "page" : undefined}><CalendarRange size={16} /> {t.budget.multiCalendarView}</Link>
      </nav>
    </div>
    {!multiView && <section className="metrics" aria-label={t.nav.budget}>
      <article className="metric hero-metric"><div className="metric-icon"><Wallet size={20} /></div><p>{t.budget.availableToBudget}<HelpTip topic="availableToBudget" /></p><strong className="number">{money(summary.available)}</strong><small>{t.budget.availableHint}</small></article>
      <article className="metric"><div className="metric-icon lavender"><Layers3 size={19} /></div><p>{t.budget.budgetedCol}</p><strong className="number">{money(summary.budgeted)}</strong><small>{summary.rows.filter(({ budgeted }) => budgeted !== 0).length} {t.budget.categoryCol.toLowerCase()}</small></article>
      <article className="metric"><div className="metric-icon peach"><ArrowDownCircle size={20} /></div><p>{t.budget.spentThisCycle}</p><strong className="number">{money(summary.spent)}</strong><small>{locale === "id" ? "Termasuk pengembalian dana" : "Includes refunds in this period"}</small></article>
    </section>}
    {calendar && !multiView ? <CalendarBudget budget={budget} budgetHref={budgetHref} /> : <section className="panel envelopes" id="envelopes"><header className="panel-header"><div>
      <h2>{monthly ? t.budget.calendarView : t.budget.envelopes}</h2>
      <p>{locale === "id" ? "Edit alokasi atau lihat detail aktivitas kategori." : "Edit assignments or open activity for a category."}</p></div>
      <div className="header-actions">
        {multiView && <MultiCycleControls view={multiView} count={comparisonCount} countOptions={comparisonCounts} selectedMonth={selectedMonth}
          currentSelection={cycle.nominalMonth} range={comparisonRange}
          rangeOptions={comparisonRanges.map((value) => ({ value, label: `${rangeVerb(value)} ${monthly ? t.budget.monthLabel.toLowerCase() : t.budget.cycleLabel.toLowerCase()}` }))}
          cycleOptions={budget.cycles.map(({ nominalMonth, startDate, endDate }) => ({ value: nominalMonth,
            label: monthly ? monthLabel(nominalMonth, locale, dateFormat) : cycleLabel(startDate, endDate, locale, dateFormat) }))} />}
        {!monthly && <Link className="button secondary" href={`/analytics?cycle=${cycle.nominalMonth}`}>{locale === "id" ? "Laporan siklus" : "Cycle report"}</Link>}
      </div>
    </header>
      {rows.length === 0 ? <EmptyState title={t.budget.emptyTitle}>{t.budget.emptyHint}</EmptyState> :
        multiView ? <MultiCycleBudget budget={budget} budgetHref={budgetHref} calendar={monthly} /> :
        <div className="table-scroll"><table className="envelope-table">
          <thead><tr><th scope="col">{t.budget.categoryCol}</th><th scope="col">{t.budget.rolloverCol}<HelpTip topic="rollover" /></th><th scope="col">{t.budget.budgetedCol}</th><th scope="col">{t.budget.activityCol}<HelpTip topic="activity" /></th><th scope="col">{t.budget.balanceCol}</th><th scope="col"><span className="sr-only">Rules</span></th></tr></thead>
          {groups.filter(({ isIncome }) => !isIncome).map((group) => {
            const entries = rows.filter((row) => row.category.groupId === group.id && (!row.category.hidden || row.available !== 0 || row.budgeted !== 0 || row.activity !== 0));
            if (!entries.length) return null;
            return <tbody key={group.id}><tr className="group-row"><th scope="rowgroup">{group.name}</th><td />
              <td className="number">{money(sumMoney(entries.map(({ budgeted }) => budgeted)))}</td>
              <td className="number"><BudgetActivityLink period={cycle} groupId={group.id} label={group.name}
                value={money(sumMoney(entries.map(({ activity }) => activity)))} budgetHref={budgetHref} dateFormat={dateFormat} /></td>
              <td className="number">{money(sumMoney(entries.map(({ available }) => available)))}</td><td /></tr>
              {entries.map((row) => <tr key={row.categoryId}>
                <th scope="row"><span className="category-name">{row.category.name}{row.rule?.isFixedBill && <span title={row.dueDate ? `${t.loans.due} ${dayLabel(row.dueDate, true, locale, dateFormat)}` : t.budget.fixedBill}><CalendarCheck2 size={15} /></span>}</span>
                  <span className={`pill rollover mobile-rollover ${row.rolloverMode}`}>{rollovers[row.rolloverMode]}</span>
                  {row.suggestedFunding > 0 && <small className="funding-hint">{locale === "id" ? "Saran" : "Suggested"} {money(row.suggestedFunding)}
                    {row.goalDate && ` ${t.budget.goalDue} ${dayLabel(row.goalDate, true, locale, dateFormat)}`}</small>}</th>
                <td><span className={`pill rollover ${row.rolloverMode}`} title={row.carried ? `${money(row.carried)}` : undefined}>{rollovers[row.rolloverMode]}</span></td>
                <td><AllocationCell cycleId={cycle.id} categoryId={row.categoryId} name={row.category.name} amount={row.budgeted} {...{ symbol, decimals }} /></td>
                <td className="number"><BudgetActivityLink period={cycle} categoryId={row.categoryId} label={row.category.name}
                  value={money(row.activity)} budgetHref={budgetHref} dateFormat={dateFormat} /></td>
                <td><span className={`balance number ${row.available < 0 ? "negative" : row.available > 0 ? "positive" : ""}`}>{money(row.available)}</span></td>
                <td><EditCategory rule={row.editableRule} id={row.categoryId} name={row.category.name} decimals={decimals}
                  targets={rows.filter(({ categoryId }) => categoryId !== row.categoryId).map(({ category }) => category)} /></td>
              </tr>)}
            </tbody>;
          })}
        </table></div>}
    </section>}
  </>;
}
