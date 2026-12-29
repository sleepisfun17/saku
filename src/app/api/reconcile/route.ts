import { NextResponse, type NextRequest } from "next/server";
import { budgetDatabase } from "@/db";
import { reconcileEntries, type ReconcileEntry } from "@/db/ledgerPage";
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";

export const runtime = "nodejs";

/** An account's entries for reconciling. Read only when the dialog opens, because it can cover years. */
export async function GET(request: NextRequest) {
  try {
    const entries = reconcileEntries(budgetDatabase(), request.nextUrl.searchParams.get("account") ?? "", getMessages(await getServerLocale()));
    return NextResponse.json<{ entries: ReconcileEntry[] }>({ entries }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Reconcile entries", error);
    return NextResponse.json({ error: "The account could not be read." }, { status: 500 });
  }
}
