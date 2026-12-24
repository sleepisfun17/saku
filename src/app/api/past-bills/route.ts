import { NextRequest, NextResponse } from "next/server";
import { budgetDatabase } from "@/db";
import { pastBillsForCategory } from "@/db/recurrence";
import { assertDate } from "@/domain/cycleEngine";
import { isMonthlyInterval, type PastBill } from "@/domain/monthAmounts";

export const runtime = "nodejs";

/** Past payments in a category by month. The schedule form asks for them only when "Fill from past bills" is pressed. */
export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  const interval = query.get("interval") ?? "";
  const windowDays = Number(query.get("window") ?? 0);
  try {
    if (!isMonthlyInterval(interval) || !Number.isInteger(windowDays) || windowDays < 0 || windowDays > 28) throw new RangeError("Invalid schedule");
    const bills = pastBillsForCategory(budgetDatabase(), {
      categoryId: query.get("category") ?? "", income: query.get("kind") === "income",
      startDate: assertDate(query.get("start") ?? ""), interval, windowDays,
    });
    return NextResponse.json<{ bills: PastBill[] }>({ bills }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (!(error instanceof RangeError)) console.error("Past bills", error);
    return NextResponse.json({ error: "Past bills could not be read." }, { status: error instanceof RangeError ? 400 : 500 });
  }
}
