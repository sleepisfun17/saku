import { Fragment } from "react";
import type { budgetWorkspace } from "@/db/budget";
import { formatMoney, sumMoney } from "@/domain/money";
import { getMessages, type Locale } from "@/i18n";
import { AllocationCell, CycleComparisonScroll, EditCategory, EditCategoryGroup } from "./budget-controls";
import { BudgetActivityLink } from "./budget-activity-link";
import { dayLabel, monthLabel } from "./page";

type Budget = ReturnType<typeof budgetWorkspace>;

export function MultiCycleBudget({
  budget,
  budgetHref,
  calendar = false,
  locale = "en",
}: {
  budget: Budget;
  budgetHref: string;
  calendar?: boolean;
  locale?: Locale;
}) {
  const t = getMessages(locale);
  const { rows, groups, cycle: selected, visibleCycles, visibleCalendarMonths,
    settings: { currencySymbol: symbol, currencyDecimals: decimals, dateFormat } } = budget;
  const money = (amount: number) => formatMoney(amount, symbol, decimals);
  const columns = (calendar ? visibleCalendarMonths.map(({ nominalMonth, rows, available, imported, startDate, endDate }) => ({
    period: { nominalMonth, startDate, endDate }, label: monthLabel(nominalMonth, locale, dateFormat), rows, available, imported, cycleId: undefined,
  })) : visibleCycles.map(({ cycle, rows, available }) => ({
    period: cycle,
    label: `${dayLabel(cycle.startDate, false, locale, dateFormat)} – ${dayLabel(cycle.endDate, false, locale, dateFormat)}`,
    rows, available, imported: undefined, cycleId: cycle.id,
  }))).map(({ rows, ...column }) => ({ ...column, byCategory: new Map(rows.map((row) => [row.categoryId, row])) }));
  const visibleRows = rows.filter(({ category, categoryId }) => !category.hidden || columns.some(({ byCategory, imported }) => {
    const { activity, budgeted, available } = byCategory.get(categoryId)!;
    return imported?.has(categoryId) || activity !== 0 || budgeted !== 0 || available !== 0;
  }));
  const currentPeriod = calendar ? budget.today.slice(0, 7) : budget.currentMonth;
  const budgetedLabel = calendar ? (locale === "id" ? "Dianggarkan" : "Budgeted") : t.budget.budgetedCol;
  const balanceLabel = calendar ? (locale === "id" ? "Saldo" : "Balance") : t.budget.balanceCol;
  const currentLabel = locale === "id" ? "Sekarang" : "Current";

  return <CycleComparisonScroll selectedPeriod={selected.nominalMonth} firstVisiblePeriod={columns[0].period.nominalMonth}
    visiblePeriodCount={columns.length} calendar={calendar}>
    <table
      className="multi-cycle-table"
      data-columns={columns.length}
      style={{ width: "100%", minWidth: `calc(var(--multi-category-width) + var(--multi-cycle-min-width) * ${columns.length})` }}
    >
      <caption className="sr-only">{calendar ? t.ui.captionMonths : t.ui.captionCycles}</caption>
      <colgroup><col className="multi-category-column" /></colgroup>
      {columns.map(({ period }) => <colgroup key={period.nominalMonth} span={3} />)}
      <thead>
        <tr>
          <th className="multi-category" scope="col" rowSpan={2}>{t.budget.categoryCol}</th>
          {columns.map(({ period, label, available }) => <th key={period.nominalMonth} scope="colgroup" colSpan={3}
            className={`multi-cycle-heading ${period.nominalMonth === selected.nominalMonth ? "selected" : ""}`}>
            <div><span>{label}</span>{period.nominalMonth === currentPeriod && <span className="multi-current">{currentLabel}</span>}</div>
            <small>{t.budget.availableToBudget} <strong title={money(available)} className={`number ${available < 0 ? "allocation-negative" : ""}`}>{money(available)}</strong></small>
          </th>)}
        </tr>
        <tr>{columns.map(({ period, label }) => <Fragment key={period.nominalMonth}>
          <th scope="col" className="multi-first" aria-label={`${budgetedLabel}, ${label}`}>{budgetedLabel}</th>
          <th scope="col" aria-label={`${t.budget.activityCol}, ${label}`}>{t.budget.activityCol}</th>
          <th scope="col" aria-label={`${balanceLabel}, ${label}`}>{balanceLabel}</th>
        </Fragment>)}</tr>
      </thead>
      <tbody>
        <tr className="total-row"><th className="multi-category" scope="row">{t.ui.total}</th>
          {columns.map(({ period, byCategory }) => {
            const amounts = [...byCategory.values()];
            const total = (key: "budgeted" | "activity" | "available") => money(sumMoney(amounts.map((row) => row[key])));
            return <Fragment key={period.nominalMonth}>
              <td className="multi-first number" title={total("budgeted")}>{total("budgeted")}</td>
              <td className="number" title={total("activity")}>{total("activity")}</td>
              <td className="number" title={total("available")}>{total("available")}</td>
            </Fragment>;
          })}
        </tr>
      </tbody>
      {groups.filter(({ isIncome }) => !isIncome).map((group) => {
        const entries = visibleRows.filter(({ category }) => category.groupId === group.id);
        if (!entries.length) return null;
        return <tbody key={group.id}>
          <tr className="group-row"><th className="multi-category" scope="rowgroup" title={group.name}><span className="category-name"><span className="category-label">{group.name}</span><EditCategoryGroup id={group.id} name={group.name} hidden={group.hidden} /></span></th>
            {columns.map(({ period, byCategory }) => {
              const amounts = entries.map(({ categoryId }) => byCategory.get(categoryId)!);
              const budgeted = money(sumMoney(amounts.map(({ budgeted }) => budgeted)));
              const balance = money(sumMoney(amounts.map(({ available }) => available)));
              return <Fragment key={period.nominalMonth}>
                <td className="multi-first number" title={budgeted}>{budgeted}</td>
                <td className="number"><BudgetActivityLink period={period} calendar={calendar} groupId={group.id} label={group.name}
                  value={money(sumMoney(amounts.map(({ activity }) => activity)))} budgetHref={budgetHref} dateFormat={dateFormat} /></td>
                <td className="number" title={balance}>{balance}</td>
              </Fragment>;
            })}
          </tr>
          {entries.map((row) => {
            const { categoryId, category } = row;
            return <tr key={categoryId}>
            <th className="multi-category" scope="row" title={category.name}><span className="category-name"><span className="category-label">{category.name}</span><EditCategory rule={row.editableRule} id={categoryId} name={category.name} groupId={category.groupId} hidden={category.hidden} isIncome={category.isIncome} groups={groups} symbol={symbol} decimals={decimals} targets={rows.filter((item) => item.categoryId !== categoryId).map((item) => item.category)} /></span></th>
            {columns.map(({ period, cycleId, label, byCategory, imported }) => {
              const { activity, available, budgeted } = byCategory.get(categoryId)!;
              const source = imported?.get(categoryId);
              const changed = source !== undefined && source !== budgeted;
              return <Fragment key={period.nominalMonth}>
                <td className={`multi-first${changed ? " calendar-assignment-changed" : ""}`} title={changed ? `Actual: ${money(source)}` : undefined}>
                  {cycleId === undefined ? <span className="multi-amount number" title={changed ? `Actual: ${money(source)}` : money(budgeted)}>{money(budgeted)}</span> :
                    <AllocationCell cycleId={cycleId} categoryId={categoryId}
                      name={`${category.name}, ${label}`} amount={budgeted} {...{ symbol, decimals }} />}
                </td>
                <td className="number"><BudgetActivityLink period={period} calendar={calendar} categoryId={categoryId} label={category.name}
                  value={money(activity)} budgetHref={budgetHref} dateFormat={dateFormat} /></td>
                <td><span title={money(available)} className={`balance number ${available < 0 ? "negative" : available > 0 ? "positive" : ""}`}>{money(available)}</span></td>
              </Fragment>;
            })}
          </tr>;
          })}
        </tbody>;
      })}
    </table>
  </CycleComparisonScroll>;
}
