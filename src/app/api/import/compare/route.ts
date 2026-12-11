import { NextResponse } from "next/server";
import { budgetDatabase } from "@/db";
import { applyActualCompare, compareWithActual, type CompareApplySelections } from "@/db/actualCompare";
import { maxActualZipBytes } from "@/domain/actualImporter";

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Select an Actual Budget ZIP backup." }, { status: 400 });
    }
    if (file.size > maxActualZipBytes) {
      return NextResponse.json({ error: "Backup file exceeds the 100 MB limit." }, { status: 400 });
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
      return NextResponse.json(report);
    }

    const report = compareWithActual(database, buffer, filters);
    return NextResponse.json(report);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to compare backup.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
