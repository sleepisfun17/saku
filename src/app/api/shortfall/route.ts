import { NextResponse, type NextRequest } from "next/server";
import { budgetDatabase } from "@/db";
import { findShortfall, type Shortfall } from "@/db/shortfall";
import { assertDate } from "@/domain/cycleEngine";

export const runtime = "nodejs";

/** What a payment would take from the backup account. Asked for while it is being typed. */
export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  const amount = Number(query.get("amount"));
  let date: string;
  try {
    date = assertDate(query.get("date") ?? "");
    if (!Number.isSafeInteger(amount) || amount >= 0) throw new RangeError("amount must be a negative integer in minor units.");
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
  try {
    const shortfall = findShortfall(budgetDatabase(), { id: query.get("id") || undefined, accountId: query.get("account") ?? "", date, amount });
    return NextResponse.json<{ shortfall: Shortfall | null }>({ shortfall }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Shortfall", error);
    return NextResponse.json({ error: "The balance could not be read." }, { status: 500 });
  }
}
