export function budgetActivitySharedId(cycle: string, categoryId?: string, groupId?: string) {
  return `budget-activity-${cycle}-${categoryId ? `category-${categoryId}` : groupId ? `group-${groupId}` : "all"}`;
}
