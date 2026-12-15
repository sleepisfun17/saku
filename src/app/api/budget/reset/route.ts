import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { budgetDatabase } from "@/db";
import { resetBudget, type ResetBudgetMode } from "@/db/resetBudget";
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const text = getMessages(await getServerLocale()).ui;
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && (!host || !["http", "https"].some((protocol) => origin === `${protocol}://${host}`))) {
    return NextResponse.json({ error: text.invalidOrigin }, { status: 403 });
  }

  try {
    const body = (await request.json()) as { mode?: string; confirmation?: string };
    if (body.confirmation !== "RESET BUDGET") {
      return NextResponse.json({ error: text.typeReset }, { status: 400 });
    }
    const mode: ResetBudgetMode = body.mode === "keep_setup" ? "keep_setup" : "empty";
    const result = resetBudget(budgetDatabase(), mode);
    revalidatePath("/", "layout");
    return NextResponse.json({ ok: true, mode, backupPath: result.backupPath });
  } catch (error) {
    console.error("Budget reset", error);
    return NextResponse.json({ error: text.resetFailed }, { status: 400 });
  }
}
