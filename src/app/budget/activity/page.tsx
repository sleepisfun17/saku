import Link from "next/link";
import { notFound } from "next/navigation";
import { budgetDatabase } from "@/db";
import { budgetWorkspace } from "@/db/budget";
import { formatMoney, sumMoney } from "@/domain/money";
import { cycleLabel, EmptyState, PageHeader } from "@/components/page";

export const metadata = { title: "Budget activity" };

export default async function BudgetActivityPage({ searchParams }: {
  searchParams: Promise<{ cycle?: string; period?: string; category?: string; group?: string; back?: string }>;
}) {
  const { cycle, period, category, group, back } = await searchParams;
  if (typeof cycle !== "string" || !/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(cycle)) notFound();
  const budget = budgetWorkspace(budgetDatabase(), cycle, undefined, { includeActivity: true, includeCalendar: period === "month" });
  const range = budget.calendar ?? budget.cycle;
  const selectedCategory = budget.rows.find(({ categoryId }) => categoryId === category)?.category;
  const selectedGroup = budget.groups.find(({ id, isIncome }) => id === group && !isIncome);
  if ((category !== undefined && !selectedCategory) || (group !== undefined && !selectedGroup)) notFound();

  const categories = new Map(budget.rows.filter((row) => (!selectedCategory || row.categoryId === selectedCategory.id) &&
    (!selectedGroup || row.category.groupId === selectedGroup.id)).map(({ categoryId, category }) => [categoryId, category.name]));
  const entries = budget.activityEntries.filter(({ categoryId }) => categories.has(categoryId)).reverse();
  const money = (value: number) => formatMoney(value, budget.settings.currencySymbol, budget.settings.currencyDecimals);
  const total = sumMoney(entries.map(({ amount }) => amount));
  const context = selectedCategory?.name ?? selectedGroup?.name;
  const budgetHref = typeof back === "string" && back.startsWith("/?") ? back : "/";

  return <>
    <PageHeader title={context ? `${context} activity` : "Budget activity"} description={cycleLabel(range.startDate, range.endDate)}
      actions={<Link className="button secondary" href={budgetHref}>Back to budget</Link>} />
    <section className="panel" aria-labelledby="activity-transactions">
      <header className="panel-header"><h2 id="activity-transactions">Transactions</h2><p>Net activity <strong className="number">{money(total)}</strong></p></header>
      {entries.length ? <div className="table-scroll" role="region" aria-label="Budget activity transactions" tabIndex={0}>
        <table className="activity-table">
          <thead><tr><th scope="col">Date</th><th scope="col">Payee</th><th scope="col">Account</th>
            <th scope="col">Category</th><th scope="col">Amount</th></tr></thead>
          <tbody>{entries.map(({ id, date, payeeName, notes, accountName, categoryId, amount, parentTransactionId }) => <tr key={id}>
            <td><time dateTime={date}>{date}</time></td>
            <td>{payeeName || "—"}{(notes || parentTransactionId) && <small className="activity-note muted">
              {parentTransactionId ? `Split item${notes ? ` · ${notes}` : ""}` : notes}</small>}</td>
            <td>{accountName}</td><td>{categories.get(categoryId)}</td>
            <td className={`number ${amount > 0 ? "color-positive" : ""}`}>{money(amount)}</td>
          </tr>)}</tbody>
        </table>
      </div> : <EmptyState title="No matching transactions" />}
    </section>
  </>;
}
