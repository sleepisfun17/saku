import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { budgetDatabase } from "@/db";
import { commitActualImport, previewActualImport } from "@/db/actualImport";
import { maxActualZipBytes } from "@/domain/actualImporter";

import { uploadError, uploadForm } from "../upload";
import { userError } from "@/i18n/errors";
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && (!host || !["http", "https"].some((protocol) => origin === `${protocol}://${host}`))) {
    return NextResponse.json({ error: getMessages(await getServerLocale()).errors.upload.wrongOriginImport }, { status: 403 });
  }
  try {
    const form = await uploadForm(request, maxActualZipBytes + 65536, ["backup","operation","digest","decimals"]);
    const file = form.get("backup");
    if (!(file instanceof File) || !file.size || file.size > maxActualZipBytes) throw userError("errors.import.chooseZip");
    const bytes = Buffer.from(await file.arrayBuffer());
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (form.get("operation") === "preview") return NextResponse.json({ ...previewActualImport(budgetDatabase(), bytes), digest });
    if (form.get("operation") === "commit" && form.get("digest") === digest) {
      const decimals = form.get("decimals");
      if (typeof decimals !== "string" || !/^[012]$/.test(decimals)) throw userError("errors.import.previewBackup");
      const result = commitActualImport(budgetDatabase(), bytes, Number(decimals));
      revalidatePath("/", "layout");
      return NextResponse.json(result);
    }
    throw userError("errors.import.previewSelectedBackup");
  } catch (error) {
    const locale = await getServerLocale();
    const { errors } = getMessages(locale);
    return uploadError(error, "Actual import", errors.import.zipTooLargeShort, errors.import.failed, 400, locale);
  }
}
