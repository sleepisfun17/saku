"use client";

import Link from "next/link";
import { m } from "motion/react";
import type { PayCycle } from "@/domain/cycleEngine";
import type { DateFormat } from "@/domain/dateFormat";
import { budgetActivitySharedId } from "@/domain/budgetActivity";
import { SPRING_CONTROL } from "./motion";
import { cycleLabel } from "./page";

export function BudgetActivityLink({ period, label, value, budgetHref, calendar, categoryId, groupId, dateFormat }: {
  period: PayCycle; label: string; value: string; budgetHref: string; calendar?: boolean; categoryId?: string; groupId?: string; dateFormat?: DateFormat;
}) {
  const query = new URLSearchParams({ cycle: period.nominalMonth, back: budgetHref });
  if (calendar) query.set("period", "month");
  if (categoryId) query.set("category", categoryId);
  if (groupId) query.set("group", groupId);
  const sharedId = budgetActivitySharedId(period.nominalMonth, categoryId, groupId);
  return <Link className="budget-activity" href={`/budget/activity?${query}`} prefetch={false} title={value}
    aria-label={`${label} activity, ${cycleLabel(period.startDate, period.endDate, "en", dateFormat)}, ${value}`}>
    <m.span layoutId={sharedId} transition={SPRING_CONTROL} className="budget-activity-shared">{value}</m.span>
  </Link>;
}
