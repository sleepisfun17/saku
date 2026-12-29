import { revalidatePath } from "next/cache";
import { budgetDatabase } from "@/db";
import { createBridgeReceipt, type BridgeReceipt, type OnSimilar } from "@/db/bridge";
import { assertDate } from "@/domain/cycleEngine";
import { UserError } from "@/i18n/errors";
import { boundedBody, UploadTooLarge } from "../../upload";
import { refuseBridgeRequest } from "../_auth";

export const runtime = "nodejs";

const maxBytes = 256 * 1024;

type Fields = Record<string, unknown>;

function fields(value: unknown, label: string): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new RangeError(`${label} must be a JSON object.`);
  return value as Fields;
}

function requiredText(value: unknown, label: string) {
  if (typeof value !== "string" || !value.trim()) throw new RangeError(`${label} must be a non-empty string.`);
  return value;
}

function optionalText(value: unknown, label: string) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new RangeError(`${label} must be a string.`);
  return value;
}

function amount(value: unknown, label: string) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value === 0) {
    throw new RangeError(`${label} must be a non-zero integer in minor units.`);
  }
  return value;
}

function parseOnSimilar(value: unknown): OnSimilar {
  const { sameAs, onDuplicate = "add" } = fields(value, "The request body");
  if (sameAs !== undefined && sameAs !== null) return { sameAs: requiredText(sameAs, "sameAs") };
  if (onDuplicate !== "add" && onDuplicate !== "ask") throw new RangeError('onDuplicate must be "add" or "ask".');
  return onDuplicate;
}

// Only the listed fields are copied, so a caller can't set other transaction columns.
function parseReceipt(value: unknown): BridgeReceipt {
  const body = fields(value, "The request body");
  const status = body.status ?? "uncleared";
  if (status !== "uncleared" && status !== "cleared") throw new RangeError('status must be "uncleared" or "cleared".');
  const splits = body.splits ?? [];
  if (!Array.isArray(splits)) throw new RangeError("splits must be a list.");
  return {
    externalId: requiredText(body.externalId, "externalId"),
    date: assertDate(requiredText(body.date, "date")),
    accountId: requiredText(body.accountId, "accountId"),
    payeeName: optionalText(body.payeeName, "payeeName"),
    amount: amount(body.amount, "amount"),
    notes: optionalText(body.notes, "notes"),
    status,
    // Splits carry their own categories, so the parent's is ignored.
    categoryId: splits.length ? undefined : optionalText(body.categoryId, "categoryId") || undefined,
    splits: splits.map((item, index) => {
      const label = `splits[${index}]`;
      const split = fields(item, label);
      return { amount: amount(split.amount, `${label}.amount`),
        categoryId: optionalText(split.categoryId, `${label}.categoryId`) || null,
        notes: optionalText(split.notes, `${label}.notes`) };
    }),
  };
}

export async function POST(request: Request) {
  const refused = refuseBridgeRequest(request);
  if (refused) return refused;
  try {
    const body: unknown = await boundedBody(request, maxBytes).json();
    const result = createBridgeReceipt(budgetDatabase(), parseReceipt(body), parseOnSimilar(body));
    if (result.status === "possible_duplicate") {
      return Response.json({ ...result, error: "Saku already has a similar transaction." }, { status: 409 });
    }
    if (result.status !== "created") return Response.json(result);
    revalidatePath("/", "layout");
    return Response.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof SyntaxError) return Response.json({ error: "The request body must be valid JSON." }, { status: 400 });
    if (error instanceof UploadTooLarge) return Response.json({ error: "The receipt is too large." }, { status: 413 });
    if (error instanceof UserError && error.key === "errors.reconcile.affected") {
      return Response.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof RangeError) return Response.json({ error: error.message }, { status: 400 });
    console.error("Saku bridge receipt failed.", error);
    return Response.json({ error: "Saku could not save the receipt." }, { status: 500 });
  }
}
