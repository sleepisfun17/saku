import Link from "next/link";
import type { PayCycle } from "@/domain/cycleEngine";
import type { DateFormat } from "@/domain/dateFormat";
import { cycleLabel } from "./page";

export function BudgetActivityLink({ period, label, value, budgetHref, calendar, categoryId, groupId, dateFormat }: {
  period: PayCycle; label: string; value: string; budgetHref: string; calendar?: boolean; categoryId?: string; groupId?: string; dateFormat?: DateFormat;
}) {
  const query = new URLSearchParams({ cycle: period.nominalMonth, back: budgetHref });
  if (calendar) query.set("period", "month");
  if (categoryId) query.set("category", categoryId);
  if (groupId) query.set("group", groupId);
  return <Link className="budget-activity" href={`/budget/activity?${query}`} prefetch={false} title={value}
    aria-label={`${label} activity, ${cycleLabel(period.startDate, period.endDate, "en", dateFormat)}, ${value}`}>{value}</Link>;
}
