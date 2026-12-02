import { notFound } from "next/navigation";
import { budgetDatabase } from "@/db";
import { budgetWorkspace, BudgetPeriodUnavailable } from "@/db/budget";

export function budgetMonth(value: unknown) {
  return typeof value === "string" && /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : undefined;
}

export function budgetForPage(month: string | undefined, options?: Parameters<typeof budgetWorkspace>[3]) {
  try {
    return budgetWorkspace(budgetDatabase(), month, undefined, options);
  } catch (error) {
    if (error instanceof BudgetPeriodUnavailable) notFound();
    throw error;
  }
}
