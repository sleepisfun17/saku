import { BudgetActivityContent } from "@/components/budget-activity-content";
import { BudgetActivityDrawer } from "@/components/budget-activity-drawer";

export default async function InterceptedBudgetActivity({ searchParams }: {
  searchParams: Promise<{ cycle?: string; period?: string; category?: string; group?: string; back?: string }>;
}) {
  return <BudgetActivityDrawer>
    <BudgetActivityContent searchParams={searchParams} inDrawer />
  </BudgetActivityDrawer>;
}
