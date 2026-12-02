import { revalidatePath } from "next/cache";
import { budgetDatabase } from "@/db";
import { previewActualRemoval, removeActualImport } from "@/db/removeActualImport";
import { boundedBody, UploadTooLarge, uploadError } from "../../upload";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && origin !== `https://${host}` && origin !== `http://${host}`) {
    return Response.json({ error: "Open the import page on this Saku instance." }, { status: 403 });
  }
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return Response.json({ error: "Send a JSON removal request." }, { status: 415 });
  }
  try {
    const { operation, token, confirmation } = (await boundedBody(request, 4096).json()) ?? {};
    if (operation === "preview") return Response.json(previewActualRemoval(budgetDatabase()));
    if (operation !== "remove" || typeof token !== "string" || confirmation !== "DELETE ACTUAL") {
      throw new RangeError("Preview the removal and type DELETE ACTUAL to confirm.");
    }
    const result = removeActualImport(budgetDatabase(), token);
    revalidatePath("/", "layout");
    return Response.json(result);
  } catch (error) {
    if (error instanceof UploadTooLarge) return Response.json({ error: "The removal request is too large." }, { status: 400 });
    if (error instanceof SyntaxError) return Response.json({ error: "Send a valid JSON removal request." }, { status: 400 });
    return uploadError(error, "Actual import removal", "The removal request is too large.", "The Actual import could not be removed.", 500);
  }
}
