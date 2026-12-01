import Link from "next/link";
import type { PayCycle } from "@/domain/cycleEngine";
import { cycleLabel } from "./page";

export function BudgetActivityLink({ period, label, value, budgetHref, calendar, categoryId, groupId }: {
  period: PayCycle; label: string; value: string; budgetHref: string; calendar?: boolean; categoryId?: string; groupId?: string;
}) {
  const query = new URLSearchParams({ cycle: period.nominalMonth, back: budgetHref });
  if (calendar) query.set("period", "month");
  if (categoryId) query.set("category", categoryId);
  if (groupId) query.set("group", groupId);
  return <Link className="budget-activity" href={`/budget/activity?${query}`} prefetch={false} title={value}
    aria-label={`${label} activity, ${cycleLabel(period.startDate, period.endDate)}, ${value}`}>{value}</Link>;
}
