import { revalidatePath } from "next/cache";
import { budgetDatabase } from "@/db";
import { commitStatement, previewStatement } from "@/db/bankStatement";
import { statementSizeLimit } from "@/domain/bankStatement";

import { uploadError, uploadForm } from "../upload";
import { userError } from "@/i18n/errors";
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && origin !== `https://${host}` && origin !== `http://${host}`) {
    return Response.json({ error: getMessages(await getServerLocale()).errors.upload.wrongOrigin }, { status: 403 });
  }
  try {
    const form = await uploadForm(request, statementSizeLimit + 350000, ["statement","account","operation","token","choices"]);
    const file = form.get("statement");
    const account = form.get("account");
    if (!(file instanceof File) || !file.size || file.size > statementSizeLimit || typeof account !== "string") {
      throw userError("errors.statement.chooseAccountAndFile");
    }
    const database = budgetDatabase();
    const source = await file.text();
    if (form.get("operation") === "preview") return Response.json(previewStatement(database, account, source));
    const token = form.get("token");
    if (form.get("operation") !== "commit" || typeof token !== "string") throw userError("errors.statement.previewFirst");
    let choices: unknown;
    try { choices = JSON.parse(String(form.get("choices") ?? "{}")); }
    catch { throw userError("errors.statement.reviewMatches"); }
    if (!choices || typeof choices !== "object" || Array.isArray(choices) || Object.values(choices).some((value) => typeof value !== "string")) {
      throw userError("errors.statement.reviewMatches");
    }
    const result = commitStatement(database, account, source, token, choices as Record<string, string>);
    revalidatePath("/", "layout");
    return Response.json(result);
  } catch (error) {
    const locale = await getServerLocale();
    const { errors } = getMessages(locale);
    return uploadError(error, "statement import", errors.statement.tooLarge, errors.statement.failed, 400, locale);
  }
}
