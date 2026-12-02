import { revalidatePath } from "next/cache";
import { budgetDatabase } from "@/db";
import { commitStatement, previewStatement } from "@/db/bankStatement";
import { statementSizeLimit } from "@/domain/bankStatement";

import { uploadError, uploadForm } from "../upload";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && origin !== `https://${host}` && origin !== `http://${host}`) return Response.json({ error: "Open the form on this Saku instance." }, { status: 403 });
  try {
    const form = await uploadForm(request, statementSizeLimit + 350000, ["statement","account","operation","token","choices"]);
    const file = form.get("statement");
    const account = form.get("account");
    if (!(file instanceof File) || !file.size || file.size > statementSizeLimit || typeof account !== "string") {
      throw new RangeError("Choose an account and a statement smaller than 2 MB.");
    }
    const database = budgetDatabase();
    const source = await file.text();
    if (form.get("operation") === "preview") return Response.json(previewStatement(database, account, source));
    const token = form.get("token");
    if (form.get("operation") !== "commit" || typeof token !== "string") throw new RangeError("Preview the statement before importing.");
    let choices: unknown;
    try { choices = JSON.parse(String(form.get("choices") ?? "{}")); }
    catch { throw new RangeError("Review the statement matches before importing."); }
    if (!choices || typeof choices !== "object" || Array.isArray(choices) || Object.values(choices).some((value) => typeof value !== "string")) {
      throw new RangeError("Review the statement matches before importing.");
    }
    const result = commitStatement(database, account, source, token, choices as Record<string, string>);
    revalidatePath("/", "layout");
    return Response.json(result);
  } catch (error) {
    return uploadError(error, "statement import", "Choose a statement smaller than 2 MB.", "The statement could not be imported.");
  }
}
