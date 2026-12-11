import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { budgetDatabase } from "@/db";
import { applyActualCompare, compareWithActual, type CompareApplySelections } from "@/db/actualCompare";
import { maxActualZipBytes } from "@/domain/actualImporter";
import { uploadError, uploadForm } from "../../upload";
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
    const formData = await uploadForm(request, maxActualZipBytes + 65536, [
      "file",
      "operation",
      "accountId",
      "fromDate",
      "toDate",
      "digest",
      "selections",
    ]);
    const file = formData.get("file");
    if (!(file instanceof File) || !file.size || file.size > maxActualZipBytes) {
      throw userError("errors.import.chooseZip");
    }

    const operation = formData.get("operation")?.toString() || "compare";
    const accountId = formData.get("accountId")?.toString().trim() || undefined;
    const fromDate = formData.get("fromDate")?.toString().trim() || undefined;
    const toDate = formData.get("toDate")?.toString().trim() || undefined;
    const filters = { accountId, fromDate, toDate };

    const buffer = Buffer.from(await file.arrayBuffer());
    const database = budgetDatabase();

    if (operation === "apply") {
      const digest = formData.get("digest")?.toString() || "";
      const selectionsRaw = formData.get("selections")?.toString() || "{}";
      const selections = JSON.parse(selectionsRaw) as CompareApplySelections;
      const report = applyActualCompare(database, buffer, digest, selections, filters);
      revalidatePath("/", "layout");
      return NextResponse.json(report);
    }

    const report = compareWithActual(database, buffer, filters);
    return NextResponse.json(report);
  } catch (error) {
    const locale = await getServerLocale();
    const { errors } = getMessages(locale);
    return uploadError(error, "Actual compare", errors.import.zipTooLargeShort, errors.compare.failed, 400, locale);
  }
}
