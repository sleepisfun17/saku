import Link from "next/link";
import { cookies } from "next/headers";
import { ArrowDownCircle, ArrowUpCircle, CalendarCheck2, CalendarDays, CalendarRange, Layers3, Target, Wallet } from "lucide-react";
import { defaultComparisonCount, maxComparisonCount, type CycleAlignment } from "@/db/budget";
import { formatMoney, sumMoney } from "@/domain/money";
import { AddSaving, AllocationCell, BudgetCreation, BudgetShortcuts, EditCategory, EditCategoryGroup, MultiCycleControls } from "@/components/budget-controls";
import { BudgetActivityLink } from "@/components/budget-activity-link";
import { CalendarBudget } from "@/components/calendar-budget";
import { DensityControl } from "@/components/density-control";
import { CYCLES_COOKIE, DENSITY_COOKIE, RANGE_COOKIE, type BudgetDensity } from "@/components/budget-preferences";
import { MultiCycleBudget } from "@/components/multi-cycle-budget";
import { breakableName, cycleLabel, CycleNavigation, dayLabel, EmptyState, monthLabel, PageHeader } from "@/components/page";
import { getMessages, fill } from "@/i18n";
import { getServerLocale } from "@/i18n/server";
import { SetupChecklist } from "@/components/setup-checklist";
import { budgetDatabase } from "@/db";
import { billSavings } from "@/db/billSaving";
import { savingToAdd } from "@/domain/billSaving";
import { setupProgress } from "@/db/setup";
import { BudgetManage } from "@/components/budget-manage";
import { HelpTip, TipLabel } from "@/components/help-tip";
import { RollingMoney } from "@/components/motion";
import { budgetForPage, budgetMonth } from "./budget-query";

const showCounts = Array.from({ length: maxComparisonCount }, (_, index) => String(index + 1));
const comparisonRanges: CycleAlignment[] = ["ending", "centered", "starting"];

export async function generateMetadata() {
  const locale = await getServerLocale();
  return { title: `Saku · ${getMessages(locale).nav.brandSubtitle}` };
}

export default async function BudgetPage({ searchParams }: { searchParams: Promise<{ cycle?: string; view?: string; cycles?: string; range?: string; hidden?: string }> }) {
  const locale = await getServerLocale();
  const t = getMessages(locale);
  const rollovers = { carry_over: t.budget.carryOver, reset_zero: t.budget.resetZero, sweep_to_category: t.budget.sweepTo } as const;
  const cookieStore = await cookies();
  const density: BudgetDensity = cookieStore.get(DENSITY_COOKIE)?.value === "comfortable" ? "comfortable" : "compact";
  const savedCycles = cookieStore.get(CYCLES_COOKIE)?.value;
  const { cycle: query, view, cycles, range, hidden } = await searchParams;
  const showHidden = hidden === "1";
  const monthly = view === "calendar" || view === "multi-calendar";
  const legacyMulti = view === "multi" || view === "multi-calendar";
  const explicitCount = showCounts.find((count) => count === cycles);
  const cookieCount = showCounts.find((count) => count === savedCycles);
  const comparisonCount = explicitCount ?? (legacyMulti ? String(defaultComparisonCount) : cookieCount ?? "1");
  const multiView = Number(comparisonCount) > 1;
  const budgetView = monthly ? (multiView ? "multi-calendar" : "calendar") : (multiView ? "multi" : undefined);
  const selectedMonth = budgetMonth(query);
  const cycleCount = comparisonCount !== "1" ? comparisonCount : undefined;
  const cycleRange = comparisonRanges.find((value) => value === range);
  const savedRange = cookieStore.get(RANGE_COOKIE)?.value;
  const comparisonRange = cycleRange ?? comparisonRanges.find((value) => value === savedRange) ?? "ending";
  const budget = budgetForPage(selectedMonth, {
    visibleCycleCount: Number(comparisonCount), cycleAlignment: comparisonRange, includeCalendar: monthly,
  });
  const setup = setupProgress(budgetDatabase());
  const { rows, groups, cycle, calendar, settings: { currencySymbol: symbol, currencyDecimals: decimals, dateFormat } } = budget;
  const summary = calendar ?? budget;
  const savings = !monthly && !multiView && cycle.nominalMonth === budget.currentMonth ? billSavings(budgetDatabase(), cycle, rows) : null;
  const money = (amount: number) => formatMoney(amount, symbol, decimals);
  // On a phone, long amounts such as Rp12.500.000 go on their own line below the category name.
  const wideAmounts = rows.some(({ budgeted, activity, available }) => [budgeted, activity, available].some((amount) => money(amount).length > 9));
  const budgetedCount = summary.rows.filter(({ budgeted }) => budgeted !== 0).length;
  const viewLink = (nextMonthly = false, nextHidden = showHidden) => {
    const parameters = new URLSearchParams();
    if (selectedMonth) parameters.set("cycle", selectedMonth);
    if (nextMonthly) parameters.set("view", "calendar");
    if (comparisonCount !== "1") parameters.set("cycles", comparisonCount);
    if (cycleRange) parameters.set("range", cycleRange);
    if (nextHidden) parameters.set("hidden", "1");
    return parameters.size ? `/?${parameters}` : "/";
  };
  const expenseGroups = groups.filter(({ isIncome }) => !isIncome);
  const hiddenCount = expenseGroups.filter((group) => group.hidden).length +
    rows.filter((row) => row.category.hidden && row.available === 0 && row.budgeted === 0 && row.activity === 0).length;
  const budgetHref = viewLink(monthly);
  const reportHref = `/analytics?cycle=${cycle.nominalMonth}`;
  const hiddenLink = !monthly && !multiView && (hiddenCount > 0 || showHidden)
    ? { href: viewLink(false, !showHidden), label: fill(showHidden ? t.budget.hideHidden : t.budget.showHidden, { count: hiddenCount }) } : undefined;
  const rangeVerb = (alignment: CycleAlignment) => {
    if (locale === "id") {
      return alignment === "ending" ? "Berakhir di" : alignment === "centered" ? "Berpusat di" : "Mulai dari";
    }
    return alignment === "ending" ? "End at" : alignment === "centered" ? "Center on" : "Start at";
  };
  return <>
    <PageHeader title={t.nav.budget} description={t.budget.description}
      className="budget-header" actions={calendar && !multiView ? undefined : <>
        {!calendar && <div className="wide-only">{rows.length > 0 && <><BudgetShortcuts cycleId={cycle.id} /><HelpTip topic="shortcuts" /></>}<BudgetCreation groups={groups} /></div>}
        <BudgetManage density={density} groups={calendar ? undefined : groups} shortcutCycleId={!calendar && rows.length > 0 ? cycle.id : undefined}
          reportHref={monthly ? undefined : reportHref} hiddenLink={hiddenLink} />
      </>} />
    {!setup.complete && !setup.dismissed && <SetupChecklist steps={setup.steps} groups={groups} />}
    <div className="budget-toolbar">
      <CycleNavigation page="/" cycle={calendar ?? cycle} activeMonth={calendar ? budget.today.slice(0, 7) : budget.currentMonth}
        view={budgetView} period={monthly ? "month" : "cycle"} navigation={budget.navigation} locale={locale} dateFormat={dateFormat} {...{ cycleCount, cycleRange }} />
      <nav className="budget-view-switch" aria-label={t.nav.budget}>
        <Link href={viewLink(false)} className="button" aria-current={!monthly ? "page" : undefined}><CalendarDays size={16} /> {t.budget.payCycleView}</Link>
        <Link href={viewLink(true)} className="button" aria-current={monthly ? "page" : undefined}><CalendarRange size={16} /> {t.budget.calendarView}</Link>
      </nav>
    </div>
    <section className="metrics budget-metrics" aria-label={t.nav.budget}>
      <article className={`metric hero-metric ${summary.available < 0 ? "is-over" : ""}`}><div className="metric-icon"><Wallet size={20} /></div><p><TipLabel text={t.budget.availableToBudget} topic="availableToBudget" /></p><strong><RollingMoney amount={summary.available} symbol={symbol} decimals={decimals} /></strong><small>{summary.available < 0 ? t.budget.overAssignedHint : t.budget.availableHint}</small></article>
      <article className="metric"><div className="metric-icon mint"><ArrowUpCircle size={20} /></div><p>{calendar ? t.budget.incomeThisMonth : t.budget.incomeThisCycle}</p><strong><RollingMoney amount={summary.income} symbol={symbol} decimals={decimals} /></strong><small>{t.budget.incomeHint}</small></article>
      <article className="metric"><div className="metric-icon lavender"><Layers3 size={19} /></div><p>{t.budget.budgetedCol}</p><strong><RollingMoney amount={summary.budgeted} symbol={symbol} decimals={decimals} /></strong><small>{budgetedCount} {budgetedCount === 1 ? t.budget.categoryUnit : t.budget.categoriesUnit}</small></article>
      <article className="metric"><div className="metric-icon peach"><ArrowDownCircle size={20} /></div><p>{calendar ? t.budget.spentThisMonth : t.budget.spentThisCycle}</p><strong><RollingMoney amount={summary.spent} symbol={symbol} decimals={decimals} /></strong><small>{locale === "id" ? "Termasuk pengembalian dana" : "Includes refunds in this period"}</small></article>
    </section>
    {calendar && !multiView ? <CalendarBudget budget={budget} budgetHref={budgetHref} density={density} locale={locale} /> : <section className="panel envelopes" id="envelopes" data-density={density}><header className="panel-header envelopes-header"><div>
      <h2>{monthly ? t.budget.calendarView : t.budget.envelopes}</h2>
      <p>{locale === "id" ? "Edit alokasi atau lihat detail aktivitas kategori." : "Edit assignments or open activity for a category."}</p></div>
      <div className="header-actions">
        <MultiCycleControls calendar={monthly} count={comparisonCount} countOptions={showCounts} selectedMonth={selectedMonth}
          currentSelection={cycle.nominalMonth} range={comparisonRange}
          rangeOptions={comparisonRanges.map((value) => ({ value, label: `${rangeVerb(value)} ${monthly ? t.budget.monthLabel.toLowerCase() : t.budget.cycleLabel.toLowerCase()}` }))}
          cycleOptions={budget.cycles.map(({ nominalMonth, startDate, endDate }) => ({ value: nominalMonth,
            label: monthly ? monthLabel(nominalMonth, locale, dateFormat) : cycleLabel(startDate, endDate, locale, dateFormat) }))} />
        <div className="wide-only">
          <DensityControl density={density} locale={locale} />
          {hiddenLink && <Link className="button secondary" href={hiddenLink.href}>{hiddenLink.label}</Link>}
          {!monthly && <Link className="button secondary" href={reportHref}>{t.budget.cycleReport}</Link>}
        </div>
      </div>
    </header>
      {rows.length === 0 ? <EmptyState title={t.budget.emptyTitle}>{t.budget.emptyHint}</EmptyState> :
        multiView ? <MultiCycleBudget budget={budget} budgetHref={budgetHref} calendar={monthly} locale={locale} /> :
        <div className="table-scroll"><table className={`envelope-table ${wideAmounts ? "wide-amounts" : ""}`}>
          <thead><tr><th scope="col">{t.budget.categoryCol}</th><th scope="col">{t.budget.rolloverCol}<HelpTip topic="rollover" /></th><th scope="col">{t.budget.budgetedCol}</th><th scope="col">{t.budget.activityCol}<HelpTip topic="activity" /></th><th scope="col">{t.budget.balanceCol}</th></tr></thead>
          {expenseGroups.map((group) => {
            const entries = rows.filter((row) => row.category.groupId === group.id && (showHidden || !row.category.hidden || row.available !== 0 || row.budgeted !== 0 || row.activity !== 0));
            if (!entries.length && (!showHidden || !group.hidden)) return null;
            return <tbody key={group.id}><tr className="group-row"><th scope="rowgroup" title={group.name}><span className="category-name"><span className="category-label">{breakableName(group.name)}{group.hidden && <span className="pill" style={{ marginLeft: 6 }}>{t.budget.hiddenBadge}</span>}</span><EditCategoryGroup id={group.id} name={group.name} hidden={group.hidden} /></span></th><td />
              <td className="number">{money(sumMoney(entries.map(({ budgeted }) => budgeted)))}</td>
              <td className="number"><BudgetActivityLink period={cycle} groupId={group.id} label={group.name}
                value={money(sumMoney(entries.map(({ activity }) => activity)))} budgetHref={budgetHref} dateFormat={dateFormat} /></td>
              <td className="number">{money(sumMoney(entries.map(({ available }) => available)))}</td></tr>
              {entries.map((row) => {
                const goalHint = row.suggestedFunding > 0
                  ? `${locale === "id" ? "Saran" : "Suggested"} ${money(row.suggestedFunding)}${row.goalDate ? ` ${t.budget.goalDue} ${dayLabel(row.goalDate, true, locale, dateFormat)}` : ""}`
                  : undefined;
                const saving = savings?.get(row.categoryId);
                const toAdd = saving ? savingToAdd(saving, summary.available) : null;
                return <tr key={row.categoryId}>
                  <th scope="row">
                    <span className="category-name" title={row.category.name}>
                      <span className="category-label">{breakableName(row.category.name)}{row.category.hidden && <span className="pill" style={{ marginLeft: 6 }}>{t.budget.hiddenBadge}</span>}</span>
                      {row.rule?.isFixedBill && <span className="category-icon" title={row.dueDate ? `${t.loans.due} ${dayLabel(row.dueDate, true, locale, dateFormat)}` : t.budget.fixedBill}><CalendarCheck2 size={14} /></span>}
                      {goalHint && <span className="category-icon goal-icon" title={goalHint} aria-label={goalHint} tabIndex={0}><Target size={14} /></span>}
                      <EditCategory rule={row.editableRule} id={row.categoryId} name={row.category.name}
                        groupId={row.category.groupId} hidden={row.category.hidden} isIncome={row.category.isIncome}
                        groups={groups} symbol={symbol} decimals={decimals}
                        targets={rows.filter(({ categoryId }) => categoryId !== row.categoryId).map(({ category }) => category)} />
                    </span>
                    {saving && <small className="bill-saving">
                      {fill(t.budget.savingEach, { amount: money(saving.each) })}
                      {saving.now > 0 && <> · <b>{fill(t.budget.savingNow, { amount: money(saving.now) })}</b></>}
                      {saving.first && <> · <b>{fill(t.budget.savingExtra, { amount: money(saving.first.amount), date: dayLabel(saving.first.date, false, locale, dateFormat) })}</b></>}
                      {saving.most && <> {fill(t.budget.savingMost, { amount: money(saving.most.amount), date: dayLabel(saving.most.date, false, locale, dateFormat) })}</>}
                      {!saving.now && !saving.first && <> · {t.budget.savingOnTrack}</>}
                      {toAdd !== null && <> <AddSaving cycleId={cycle.id} categoryId={row.categoryId} name={row.category.name}
                        budgeted={row.budgeted} amount={toAdd} symbol={symbol} decimals={decimals} /></>}
                    </small>}
                    {row.rolloverMode !== "carry_over" && <span className={`pill rollover mobile-rollover ${row.rolloverMode}`}>{rollovers[row.rolloverMode]}</span>}
                  </th>
                  <td>{row.rolloverMode !== "carry_over" && <span className={`pill rollover ${row.rolloverMode}`} title={row.carried ? `${money(row.carried)}` : undefined}>{rollovers[row.rolloverMode]}</span>}</td>
                <td><AllocationCell cycleId={cycle.id} categoryId={row.categoryId} name={row.category.name} amount={row.budgeted} {...{ symbol, decimals }} /></td>
                <td className="number"><BudgetActivityLink period={cycle} categoryId={row.categoryId} label={row.category.name}
                  value={money(row.activity)} budgetHref={budgetHref} dateFormat={dateFormat} /></td>
                <td><span className={`balance number ${row.available < 0 ? "negative" : row.available > 0 ? "positive" : ""}`}>{money(row.available)}</span></td>
              </tr>;
              })}
            </tbody>;
          })}
        </table></div>}
    </section>}
  </>;
}
