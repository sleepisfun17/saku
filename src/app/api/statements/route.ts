import { revalidatePath } from "next/cache";
import { budgetDatabase } from "@/db";
import { commitStatement, previewStatement } from "@/db/bankStatement";
import { statementSizeLimit } from "@/domain/bankStatement";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && origin !== `https://${host}` && origin !== `http://${host}`) return Response.json({ error: "Open the form on this Saku instance." }, { status: 403 });
  if (Number(request.headers.get("content-length")) > statementSizeLimit + 350000) {
    return Response.json({ error: "Choose a statement smaller than 2 MB." }, { status: 413 });
  }
  try {
    const form = await request.formData();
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
    const choices = JSON.parse(String(form.get("choices") ?? "{}"));
    if (!choices || typeof choices !== "object" || Array.isArray(choices) || Object.values(choices).some((value) => typeof value !== "string")) {
      throw new RangeError("Review the statement matches before importing.");
    }
    const result = commitStatement(database, account, source, token, choices);
    revalidatePath("/", "layout");
    return Response.json(result);
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Statement import failed." }, { status: 400 });
  }
}
