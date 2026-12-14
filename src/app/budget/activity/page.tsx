import { ActivityEntrance } from "@/components/animated-details";
import { BudgetActivityContent } from "@/components/budget-activity-content";
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";

export async function generateMetadata() {
  const locale = await getServerLocale();
  return { title: getMessages(locale).budget.activityTitle };
}

export default async function BudgetActivityPage({ searchParams }: {
  searchParams: Promise<{ cycle?: string; period?: string; category?: string; group?: string; back?: string }>;
}) {
  return <ActivityEntrance><BudgetActivityContent searchParams={searchParams} /></ActivityEntrance>;
}
