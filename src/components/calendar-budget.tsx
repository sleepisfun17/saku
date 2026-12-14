import type { budgetWorkspace } from "@/db/budget";
import { formatMoney, sumMoney } from "@/domain/money";
import { getMessages, type Locale } from "@/i18n";
import { BudgetActivityLink } from "./budget-activity-link";
import type { BudgetDensity } from "./budget-preferences";
import { cycleLabel, EmptyState } from "./page";

export function CalendarBudget({
  budget,
  budgetHref,
  density = "compact",
  locale = "en",
}: {
  budget: ReturnType<typeof budgetWorkspace>;
  budgetHref: string;
  density?: BudgetDensity;
  locale?: Locale;
}) {
  const t = getMessages(locale);
  const isId = locale === "id";
  const { calendar, cycle, groups, rows, settings: { currencySymbol, currencyDecimals, dateFormat } } = budget;
  if (!calendar) return null;
  const money = (value: number) => formatMoney(value, currencySymbol, currencyDecimals);
  const monthly = new Map(calendar.rows.map((row) => [row.categoryId, row]));
  const entries = rows.map((row) => ({ ...row, imported: calendar.imported.get(row.categoryId), month: monthly.get(row.categoryId)! }))
    .filter(({ category, imported, month, activity, available }) => !category.hidden || imported !== undefined ||
      month.budgeted !== 0 || month.activity !== 0 || month.available !== 0 || activity !== 0 || available !== 0);

  return <section className="panel" data-density={density} aria-labelledby="calendar-comparison"><header className="panel-header"><div>
    <h2 id="calendar-comparison">{isId ? "Perbandingan kalender" : "Calendar comparison"}</h2>
    <p>{isId
      ? "Bulan berjalan dari tanggal 1 sampai hari terakhir. Perbandingan memakai pengaturan sisa Actual jika tersedia, dan aturan Saku untuk periode lain."
      : "Months run from the 1st through the last day. The comparison uses imported Actual rollover settings where available and Saku rules for other periods."}</p>
    <p>{isId
      ? `Siklus gajian pasangannya berjalan ${cycleLabel(cycle.startDate, cycle.endDate, locale, dateFormat)}.`
      : `The matching payday cycle runs ${cycleLabel(cycle.startDate, cycle.endDate, locale, dateFormat)}.`}</p>
  </div></header>
    {entries.length ? <div className="table-scroll" role="region" aria-label={isId ? "Perbandingan kalender dan siklus gaji" : "Calendar and pay-cycle comparison"} tabIndex={0}>
      <table className="calendar-budget-table">
        <thead><tr>
          <th scope="col">{t.budget.categoryCol}</th>
          <th scope="col">{isId ? "Impor" : "Imported budgeted"}</th>
          <th scope="col">{isId ? "Dianggarkan" : "Budgeted"}</th>
          <th scope="col">{isId ? "Aktivitas bulan" : "Month activity"}</th>
          <th scope="col">{isId ? "Saldo bulan" : "Month balance"}</th>
          <th scope="col">{isId ? "Aktivitas siklus" : "Cycle activity"}</th>
          <th scope="col">{isId ? "Tersedia siklus" : "Cycle available"}</th>
        </tr></thead>
        {groups.filter(({ isIncome }) => !isIncome).map(({ id, name }) => {
          const groupEntries = entries.filter(({ category }) => category.groupId === id);
          if (!groupEntries.length) return null;
          return <tbody key={id}>
            <tr className="group-row"><th colSpan={7} scope="rowgroup" title={name}><span className="category-label">{name}</span></th></tr>
            {groupEntries.map(({ category, imported, month, activity, available }) => <tr key={category.id}>
              <th scope="row">{category.name}</th><td className="number muted">{imported === undefined ? "—" : money(imported)}</td>
              <td className={`number ${imported !== undefined && imported !== month.budgeted ? "calendar-assignment-changed" : ""}`}>{money(month.budgeted)}</td>
              <td className="number"><BudgetActivityLink period={calendar} calendar categoryId={category.id} label={category.name}
                value={money(month.activity)} budgetHref={budgetHref} dateFormat={dateFormat} /></td>
              <td className={`number ${month.available < 0 ? "color-negative" : ""}`}>{money(month.available)}</td>
              <td className="number"><BudgetActivityLink period={cycle} categoryId={category.id} label={category.name}
                value={money(activity)} budgetHref={budgetHref} dateFormat={dateFormat} /></td>
              <td className={`number ${available < 0 ? "color-negative" : ""}`}>{money(available)}</td>
            </tr>)}
          </tbody>;
        })}
        <tfoot><tr><th scope="row">Total</th>
          <td className="number muted">{calendar.imported.size ? money(sumMoney(entries.map(({ imported }) => imported ?? 0))) : "—"}</td>
          <td className="number">{money(sumMoney(entries.map(({ month }) => month.budgeted)))}</td>
          <td className="number"><BudgetActivityLink period={calendar} calendar label="All categories"
            value={money(sumMoney(entries.map(({ month }) => month.activity)))} budgetHref={budgetHref} dateFormat={dateFormat} /></td>
          <td className="number">{money(sumMoney(entries.map(({ month }) => month.available)))}</td>
          <td className="number"><BudgetActivityLink period={cycle} label="All categories"
            value={money(sumMoney(entries.map(({ activity }) => activity)))} budgetHref={budgetHref} dateFormat={dateFormat} /></td>
          <td className="number">{money(sumMoney(entries.map(({ available }) => available)))}</td>
        </tr></tfoot>
      </table>
    </div> : <EmptyState title="Add or import envelopes to compare" />}
  </section>;
}
