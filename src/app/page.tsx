import Link from "next/link";
import { ArrowDownCircle, CalendarCheck2, CalendarDays, CalendarRange, Columns3, Layers3, Wallet } from "lucide-react";
import { budgetDatabase } from "@/db";
import { budgetWorkspace, defaultComparisonCount, maxComparisonCount } from "@/db/budget";
import { formatMoney, sumMoney } from "@/domain/money";
import { AllocationCell, BudgetCreation, BudgetShortcuts, EditCategory, MultiCycleCount } from "@/components/budget-controls";
import { CalendarBudget } from "@/components/calendar-budget";
import { MultiCycleBudget } from "@/components/multi-cycle-budget";
import { CycleNavigation, EmptyState, PageHeader } from "@/components/page";

const rollovers = { carry_over: "Carry over", reset_zero: "Reset", sweep_to_category: "Sweep" } as const;
const comparisonCounts = Array.from({ length: maxComparisonCount - 1 }, (_, index) => String(index + 2));

export default async function BudgetPage({ searchParams }: { searchParams: Promise<{ cycle?: string; view?: string; cycles?: string }> }) {
  const { cycle: query, view, cycles } = await searchParams;
  const multi = view === "multi";
  const monthly = view === "calendar";
  const selectedMonth = typeof query === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(query) ? query : undefined;
  const cycleCount = comparisonCounts.find((count) => count === cycles);
  const comparisonCount = cycleCount ?? String(defaultComparisonCount);
  const budget = budgetWorkspace(budgetDatabase(), selectedMonth, undefined, {
    visibleCycleCount: multi ? Number(comparisonCount) : 1, includeCalendar: monthly,
  });
  const { rows, groups, cycle, calendar, settings: { currencySymbol: symbol, currencyDecimals: decimals } } = budget;
  const summary = calendar ?? budget;
  const money = (amount: number) => formatMoney(amount, symbol, decimals);
  const viewLink = (nextView?: "multi" | "calendar") => {
    const parameters = new URLSearchParams();
    if (selectedMonth) parameters.set("cycle", selectedMonth);
    if (nextView) parameters.set("view", nextView);
    if (cycleCount) parameters.set("cycles", cycleCount);
    return parameters.size ? `/?${parameters}` : "/";
  };
  return <>
    <PageHeader title="Budget" description="Assign your money and track spending from one payday to the next."
      actions={calendar ? undefined : <>{rows.length > 0 && <BudgetShortcuts cycleId={cycle.id} />}<BudgetCreation groups={groups} /></>} />
    <div className="budget-toolbar">
      <CycleNavigation page="/" cycle={calendar ?? cycle} activeMonth={calendar ? budget.today.slice(0, 7) : budget.currentMonth}
        view={calendar ? "calendar" : multi ? "multi" : undefined} period={calendar ? "month" : "cycle"} cycleCount={cycleCount} />
      <nav className="budget-view-switch" aria-label="Budget view">
        <Link href={viewLink()} className="button" aria-current={!multi && !calendar ? "page" : undefined}><CalendarDays size={16} /> Single cycle</Link>
        <Link href={viewLink("multi")} className="button" aria-current={multi ? "page" : undefined}><Columns3 size={16} /> Multi-cycle</Link>
        <Link href={viewLink("calendar")} className="button" aria-current={calendar ? "page" : undefined}><CalendarRange size={16} /> Calendar month</Link>
      </nav>
    </div>
    {!multi && <section className="metrics" aria-label={calendar ? "Calendar month summary" : "Cycle summary"}>
      <article className="metric hero-metric"><div className="metric-icon"><Wallet size={20} /></div><p>Available to budget</p><strong className="number">{money(summary.available)}</strong><small>Unassigned on-budget funds</small></article>
      <article className="metric"><div className="metric-icon lavender"><Layers3 size={19} /></div><p>{calendar ? "Budgeted this month" : "Assigned this cycle"}</p><strong className="number">{money(summary.budgeted)}</strong><small>Across {summary.rows.filter(({ budgeted }) => budgeted !== 0).length} categories</small></article>
      <article className="metric"><div className="metric-icon peach"><ArrowDownCircle size={20} /></div><p>Net spending</p><strong className="number">{money(summary.spent)}</strong><small>Includes refunds in this {calendar ? "month" : "cycle"}</small></article>
    </section>}
    {calendar ? <CalendarBudget budget={budget} /> : <section className="panel envelopes"><header className="panel-header"><div><h2>Envelopes</h2><p>Click an assigned amount to edit it.</p></div>
      <div className="header-actions">
        {multi && <MultiCycleCount count={comparisonCount} options={comparisonCounts} selectedMonth={selectedMonth} />}
        <Link className="button secondary" href={`/analytics?cycle=${cycle.nominalMonth}`}>Cycle report</Link>
      </div>
    </header>
      {rows.length === 0 ? <EmptyState title="Create your first budget group and category">You can also import your existing envelopes from <Link className="text-link" href="/settings/import">an Actual backup</Link>.</EmptyState> :
        multi ? <MultiCycleBudget budget={budget} /> :
        <div className="table-scroll"><table className="envelope-table">
          <thead><tr><th scope="col">Category</th><th scope="col">Rollover</th><th scope="col">Assigned</th><th scope="col">Activity</th><th scope="col">Available</th><th scope="col"><span className="sr-only">Rules</span></th></tr></thead>
          {groups.filter(({ isIncome }) => !isIncome).map((group) => {
            const entries = rows.filter((row) => row.category.groupId === group.id && (!row.category.hidden || row.available !== 0 || row.budgeted !== 0 || row.activity !== 0));
            if (!entries.length) return null;
            return <tbody key={group.id}><tr className="group-row"><th scope="rowgroup">{group.name}</th><td />
              <td className="number">{money(sumMoney(entries.map(({ budgeted }) => budgeted)))}</td>
              <td className="number">{money(sumMoney(entries.map(({ activity }) => activity)))}</td>
              <td className="number">{money(sumMoney(entries.map(({ available }) => available)))}</td><td /></tr>
              {entries.map((row) => <tr key={row.categoryId}>
                <th scope="row"><span className="category-name">{row.category.name}{row.rule?.isFixedBill && <span title={row.dueDate ? `Due ${row.dueDate}` : "Fixed bill"}><CalendarCheck2 size={15} /></span>}</span>
                  <span className={`pill rollover mobile-rollover ${row.rolloverMode}`}>{rollovers[row.rolloverMode]}</span>
                  {row.suggestedFunding > 0 && <small className="funding-hint">Suggested {money(row.suggestedFunding)}</small>}</th>
                <td><span className={`pill rollover ${row.rolloverMode}`} title={row.carried ? `${money(row.carried)} from the previous cycle` : undefined}>{rollovers[row.rolloverMode]}</span></td>
                <td><AllocationCell cycleId={cycle.id} categoryId={row.categoryId} name={row.category.name} amount={row.budgeted} {...{ symbol, decimals }} /></td>
                <td className={`number ${row.activity === 0 ? "muted" : ""}`}>{money(row.activity)}</td>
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
