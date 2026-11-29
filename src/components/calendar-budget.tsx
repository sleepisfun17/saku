import type { budgetWorkspace } from "@/db/budget";
import { formatMoney, sumMoney } from "@/domain/money";
import { cycleLabel, EmptyState } from "./page";

export function CalendarBudget({ budget }: { budget: ReturnType<typeof budgetWorkspace> }) {
  const { calendar, cycle, groups, rows, settings: { currencySymbol, currencyDecimals } } = budget;
  if (!calendar) return null;
  const money = (value: number) => formatMoney(value, currencySymbol, currencyDecimals);
  const entries = rows.map((row) => ({ ...row, imported: calendar.imported.get(row.categoryId), calendarActivity: calendar.activity.get(row.categoryId) ?? 0 }))
    .filter(({ category, imported, calendarActivity, budgeted, activity, available }) =>
      !category.hidden || imported !== undefined || calendarActivity !== 0 || budgeted !== 0 || activity !== 0 || available !== 0);

  return <section className="panel" aria-labelledby="calendar-comparison"><header className="panel-header"><div>
    <h2 id="calendar-comparison">Calendar comparison</h2>
    <p>Compare imported assignments and activity with the same month in Actual Budget.</p>
    <p>The matching payday cycle runs {cycleLabel(cycle.startDate, cycle.endDate)}.</p>
  </div></header>
    {entries.length ? <div className="table-scroll" role="region" aria-label="Calendar and pay-cycle comparison" tabIndex={0}>
      <table className="calendar-budget-table">
        <thead><tr><th scope="col">Category</th><th scope="col">Imported assignment</th><th scope="col">Saku assigned</th>
          <th scope="col">Calendar activity</th><th scope="col">Cycle activity</th><th scope="col">Cycle available</th></tr></thead>
        {groups.filter(({ isIncome }) => !isIncome).map(({ id, name }) => {
          const groupEntries = entries.filter(({ category }) => category.groupId === id);
          if (!groupEntries.length) return null;
          return <tbody key={id}>
            <tr className="group-row"><th colSpan={6} scope="rowgroup">{name}</th></tr>
            {groupEntries.map(({ category, imported, budgeted, calendarActivity, activity, available }) => <tr key={category.id}>
              <th scope="row">{category.name}</th><td className="number muted">{imported === undefined ? "—" : money(imported)}</td>
              <td className={`number ${imported !== undefined && imported !== budgeted ? "calendar-assignment-changed" : ""}`}>{money(budgeted)}</td>
              <td className="number">{money(calendarActivity)}</td><td className="number">{money(activity)}</td>
              <td className={`number ${available < 0 ? "color-negative" : ""}`}>{money(available)}</td>
            </tr>)}
          </tbody>;
        })}
        <tfoot><tr><th scope="row">Total</th>
          <td className="number muted">{calendar.imported.size ? money(sumMoney(entries.map(({ imported }) => imported ?? 0))) : "—"}</td>
          <td className="number">{money(sumMoney(entries.map(({ budgeted }) => budgeted)))}</td>
          <td className="number">{money(sumMoney(entries.map(({ calendarActivity }) => calendarActivity)))}</td>
          <td className="number">{money(sumMoney(entries.map(({ activity }) => activity)))}</td>
          <td className="number">{money(sumMoney(entries.map(({ available }) => available)))}</td>
        </tr></tfoot>
      </table>
    </div> : <EmptyState title="Add or import envelopes to compare" />}
  </section>;
}
