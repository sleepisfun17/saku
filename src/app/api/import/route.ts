import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { budgetDatabase } from "@/db";
import { commitActualImport, previewActualImport } from "@/db/actualImport";
import { maxActualZipBytes } from "@/domain/actualImporter";

import { uploadError, uploadForm } from "../upload";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && (!host || !["http", "https"].some((protocol) => origin === `${protocol}://${host}`))) {
    return NextResponse.json({ error: "Open the import form on this Saku instance." }, { status: 403 });
  }
  try {
    const form = await uploadForm(request, maxActualZipBytes + 65536, ["backup","operation","digest","decimals"]);
    const file = form.get("backup");
    if (!(file instanceof File) || !file.size || file.size > maxActualZipBytes) throw new RangeError("Choose an Actual Budget ZIP smaller than 100 MB.");
    const bytes = Buffer.from(await file.arrayBuffer());
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (form.get("operation") === "preview") return NextResponse.json({ ...previewActualImport(budgetDatabase(), bytes), digest });
    if (form.get("operation") === "commit" && form.get("digest") === digest) {
      const decimals = form.get("decimals");
      if (typeof decimals !== "string" || !/^[012]$/.test(decimals)) throw new RangeError("Preview the backup before importing.");
      const result = commitActualImport(budgetDatabase(), bytes, Number(decimals));
      revalidatePath("/", "layout");
      return NextResponse.json(result);
    }
    throw new RangeError("Preview the selected backup before importing.");
  } catch (error) {
    return uploadError(error, "Actual import", "Choose a ZIP smaller than 100 MB.", "The Actual backup could not be read or imported.");
  }
}
