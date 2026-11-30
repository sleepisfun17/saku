import { Fragment } from "react";
import type { budgetWorkspace } from "@/db/budget";
import { formatMoney, sumMoney } from "@/domain/money";
import { AllocationCell, CycleComparisonScroll } from "./budget-controls";
import { cycleLabel } from "./page";

type Budget = ReturnType<typeof budgetWorkspace>;

export function MultiCycleBudget({ budget }: { budget: Budget }) {
  const { rows, groups, cycle: selected, visibleCycles, settings: { currencySymbol: symbol, currencyDecimals: decimals } } = budget;
  const money = (amount: number) => formatMoney(amount, symbol, decimals);
  const columns = visibleCycles.map((report) => ({
    ...report,
    label: cycleLabel(report.cycle.startDate, report.cycle.endDate),
    byCategory: new Map(report.rows.map((row) => [row.categoryId, row])),
  }));
  const visible = new Set(columns.flatMap(({ rows }) => rows
    .filter(({ category, budgeted, activity, available }) => !category.hidden || budgeted !== 0 || activity !== 0 || available !== 0)
    .map(({ categoryId }) => categoryId)));

  return <CycleComparisonScroll selectedCycleId={selected.id} visibleCycleCount={columns.length}>
    <table className="multi-cycle-table" style={{ minWidth: `calc(var(--multi-category-width) + var(--multi-cycle-width) * ${columns.length})` }}>
      <caption className="sr-only">Envelope assignments and balances across pay cycles</caption>
      <colgroup className="multi-category-column"><col /></colgroup>
      {columns.map(({ cycle }) => <colgroup key={cycle.id} span={3} />)}
      <thead>
        <tr>
          <th className="multi-category" scope="col" rowSpan={2}>Category</th>
          {columns.map(({ cycle, label, available }) => <th key={cycle.id} scope="colgroup" colSpan={3}
            className={`multi-cycle-heading ${cycle.id === selected.id ? "selected" : ""}`}>
            <div><span>{label}</span>{cycle.nominalMonth === budget.currentMonth && <span className="multi-current">Current</span>}</div>
            <small>Available to budget <strong className={`number ${available < 0 ? "allocation-negative" : ""}`}>{money(available)}</strong></small>
          </th>)}
        </tr>
        <tr>{columns.map(({ cycle, label }) => <Fragment key={cycle.id}>
          <th scope="col" className="multi-first" aria-label={`Assigned, ${label}`}>Assigned</th>
          <th scope="col" aria-label={`Activity, ${label}`}>Activity</th>
          <th scope="col" aria-label={`Available, ${label}`}>Available</th>
        </Fragment>)}</tr>
      </thead>
      {groups.filter(({ isIncome }) => !isIncome).map((group) => {
        const entries = rows.filter(({ category, categoryId }) => category.groupId === group.id && visible.has(categoryId));
        if (!entries.length) return null;
        return <tbody key={group.id}>
          <tr className="group-row"><th className="multi-category" scope="rowgroup">{group.name}</th>
            {columns.map(({ cycle, byCategory }) => {
              const amounts = entries.map(({ categoryId }) => byCategory.get(categoryId)!);
              return <Fragment key={cycle.id}>
                <td className="multi-first number">{money(sumMoney(amounts.map(({ budgeted }) => budgeted)))}</td>
                <td className="number">{money(sumMoney(amounts.map(({ activity }) => activity)))}</td>
                <td className="number">{money(sumMoney(amounts.map(({ available }) => available)))}</td>
              </Fragment>;
            })}
          </tr>
          {entries.map(({ categoryId, category }) => <tr key={categoryId}>
            <th className="multi-category" scope="row">{category.name}</th>
            {columns.map(({ cycle, label, byCategory }) => {
              const { activity, available, budgeted } = byCategory.get(categoryId)!;
              return <Fragment key={cycle.id}>
                <td className="multi-first"><AllocationCell cycleId={cycle.id} categoryId={categoryId}
                  name={`${category.name}, ${label}`} amount={budgeted} {...{ symbol, decimals }} /></td>
                <td className={`number ${activity === 0 ? "muted" : ""}`}>{money(activity)}</td>
                <td><span className={`balance number ${available < 0 ? "negative" : available > 0 ? "positive" : ""}`}>{money(available)}</span></td>
              </Fragment>;
            })}
          </tr>)}
        </tbody>;
      })}
    </table>
  </CycleComparisonScroll>;
}
