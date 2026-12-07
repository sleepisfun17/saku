import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { budgetDatabase, readSettings } from "@/db";
import { backupSizeLimit, exportBudgetBackup, previewBudgetBackup, restoreBudgetBackup } from "@/db/backup";
import { localDate } from "@/domain/cycleEngine";

import { uploadError, uploadForm } from "../upload";
import { userError } from "@/i18n/errors";
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  const database = budgetDatabase();
  const date = localDate(readSettings(database).timeZone);
  return new Response(exportBudgetBackup(database), { headers: { "Content-Type": "application/json",
    "Content-Disposition": `attachment; filename="saku-backup-${date}.json"`, "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && origin !== `https://${host}` && origin !== `http://${host}`) {
    return Response.json({ error: getMessages(await getServerLocale()).errors.upload.wrongOrigin }, { status: 403 });
  }
  try {
    const form = await uploadForm(request, backupSizeLimit + 65536, ["backup","operation","digest","confirm"]);
    const file = form.get("backup");
    if (!(file instanceof File) || !file.size || file.size > backupSizeLimit) throw userError("errors.backup.chooseFile");
    const source = await file.text();
    const digest = createHash("sha256").update(source).digest("hex");
    const database = budgetDatabase();
    if (form.get("operation") === "preview") return Response.json({ digest, counts: previewBudgetBackup(database, source) });
    if (form.get("operation") !== "restore" || form.get("digest") !== digest || form.get("confirm") !== "RESTORE") {
      throw userError("errors.backup.confirmRestore");
    }
    restoreBudgetBackup(database, source);
    revalidatePath("/", "layout");
    return Response.json({ restored: true });
  } catch (error) {
    const locale = await getServerLocale();
    const { errors } = getMessages(locale);
    return uploadError(error, "backup processing", errors.backup.tooLarge, errors.backup.failed, 400, locale);
  }
}
