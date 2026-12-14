import Link from "next/link";
import { notFound } from "next/navigation";
import { formatMoney, sumMoney } from "@/domain/money";
import { cycleLabel, dayLabel, EmptyState, PageHeader } from "@/components/page";
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";
import { budgetForPage, budgetMonth } from "../../budget-query";
import { ActivityEntrance } from "@/components/animated-details";

export async function generateMetadata() {
  const locale = await getServerLocale();
  return { title: getMessages(locale).budget.activityTitle };
}

export default async function BudgetActivityPage({ searchParams }: {
  searchParams: Promise<{ cycle?: string; period?: string; category?: string; group?: string; back?: string }>;
}) {
  const locale = await getServerLocale();
  const t = getMessages(locale);
  const { cycle, period, category, group, back } = await searchParams;
  const month = budgetMonth(cycle);
  if (!month) notFound();
  const budget = budgetForPage(month, { includeActivity: true, includeCalendar: period === "month" });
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
  const budgetHref = typeof back === "string" && (back.startsWith("/?") || back.startsWith("/analytics?")) ? back : "/";

  return <ActivityEntrance><>
    <PageHeader title={context ? `${context}` : t.budget.activityTitle} description={cycleLabel(range.startDate, range.endDate, locale, budget.settings.dateFormat)}
      actions={<Link className="button secondary" href={budgetHref}>{t.budget.activityBack}</Link>} />
    <section className="panel" aria-labelledby="activity-transactions">
      <header className="panel-header"><h2 id="activity-transactions">{t.nav.transactions}</h2><p>{t.budget.activityCol}: <strong className="number">{money(total)}</strong></p></header>
      {entries.length ? <div className="table-scroll" role="region" aria-label={t.nav.transactions} tabIndex={0}>
        <table className="activity-table">
          <thead><tr><th scope="col">{t.common.date}</th><th scope="col">{t.common.payee}</th><th scope="col">{t.common.account}</th>
            <th scope="col">{t.common.category}</th><th scope="col">{t.common.amount}</th></tr></thead>
          <tbody>{entries.map(({ id, date, payeeName, notes, accountName, categoryId, amount, parentTransactionId }) => <tr key={id}>
            <td><time dateTime={date}>{dayLabel(date, true, locale, budget.settings.dateFormat)}</time></td>
            <td>{payeeName || "—"}{(notes || parentTransactionId) && <small className="activity-note muted">
              {parentTransactionId ? `${t.ledger.splitItem}${notes ? ` · ${notes}` : ""}` : notes}</small>}</td>
            <td>{accountName}</td><td>{categories.get(categoryId)}</td>
            <td className={`number ${amount > 0 ? "color-positive" : ""}`}>{money(amount)}</td>
          </tr>)}</tbody>
        </table>
      </div> : <EmptyState title={t.budget.activityEmpty} />}
    </section>
  </></ActivityEntrance>;
}
