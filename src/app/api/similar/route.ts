import { NextResponse, type NextRequest } from "next/server";
import { budgetDatabase } from "@/db";
import { similarEntries, type SimilarEntry } from "@/db/similarEntries";
import { assertDate } from "@/domain/cycleEngine";

export const runtime = "nodejs";

/** Entries that a new transaction may repeat. Asked for while it is being typed. */
export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  const amount = Number(query.get("amount"));
  let date: string;
  try {
    date = assertDate(query.get("date") ?? "");
    if (!Number.isSafeInteger(amount) || amount === 0) throw new RangeError("amount must be a non-zero integer in minor units.");
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
  try {
    const entries = similarEntries(budgetDatabase(), { accountId: query.get("account") ?? "", date, amount });
    return NextResponse.json<{ entries: SimilarEntry[] }>({ entries }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Similar entries", error);
    return NextResponse.json({ error: "The transactions could not be read." }, { status: 500 });
  }
}
