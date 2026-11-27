import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { budgetDatabase, readSettings } from "@/db";
import { backupSizeLimit, exportBudgetBackup, previewBudgetBackup, restoreBudgetBackup } from "@/db/backup";
import { localDate } from "@/domain/cycleEngine";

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
  if (origin && origin !== `https://${host}` && origin !== `http://${host}`) return Response.json({ error: "Open the form on this Saku instance." }, { status: 403 });
  if (Number(request.headers.get("content-length")) > backupSizeLimit + 65536) {
    return Response.json({ error: "Choose a backup smaller than 128 MB." }, { status: 413 });
  }
  try {
    const form = await request.formData();
    const file = form.get("backup");
    if (!(file instanceof File) || !file.size || file.size > backupSizeLimit) throw new RangeError("Choose a Saku backup smaller than 128 MB.");
    const source = await file.text();
    const digest = createHash("sha256").update(source).digest("hex");
    const database = budgetDatabase();
    if (form.get("operation") === "preview") return Response.json({ digest, counts: previewBudgetBackup(database, source) });
    if (form.get("operation") !== "restore" || form.get("digest") !== digest || form.get("confirm") !== "RESTORE") {
      throw new RangeError("Review the backup and type RESTORE to confirm.");
    }
    restoreBudgetBackup(database, source);
    revalidatePath("/", "layout");
    return Response.json({ restored: true });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Restore failed." }, { status: 400 });
  }
}
