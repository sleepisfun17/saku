import { revalidatePath } from "next/cache";
import { budgetDatabase } from "@/db";
import { previewActualRemoval, removeActualImport } from "@/db/removeActualImport";
import { boundedBody, UploadTooLarge, uploadError } from "../../upload";
import { userError } from "@/i18n/errors";
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && origin !== `https://${host}` && origin !== `http://${host}`) {
    return Response.json({ error: getMessages(await getServerLocale()).errors.upload.wrongOriginImportPage }, { status: 403 });
  }
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return Response.json({ error: getMessages(await getServerLocale()).errors.upload.jsonRequired }, { status: 415 });
  }
  try {
    const { operation, token, confirmation } = (await boundedBody(request, 4096).json()) ?? {};
    if (operation === "preview") return Response.json(previewActualRemoval(budgetDatabase()));
    if (operation !== "remove" || typeof token !== "string" || confirmation !== "DELETE ACTUAL") {
      throw userError("errors.import.confirmRemoval");
    }
    const result = removeActualImport(budgetDatabase(), token);
    revalidatePath("/", "layout");
    return Response.json(result);
  } catch (error) {
    const locale = await getServerLocale();
    const { errors } = getMessages(locale);
    if (error instanceof UploadTooLarge) return Response.json({ error: errors.import.removalTooLarge }, { status: 400 });
    if (error instanceof SyntaxError) return Response.json({ error: errors.upload.jsonInvalid }, { status: 400 });
    return uploadError(error, "Actual import removal", errors.import.removalTooLarge, errors.import.removalFailed, 500, locale);
  }
}
