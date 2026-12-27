import { budgetDatabase } from "@/db";
import { bridgeMetadata } from "@/db/bridge";
import { refuseBridgeRequest } from "../_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const refused = refuseBridgeRequest(request);
  if (refused) return refused;
  try {
    return Response.json(bridgeMetadata(budgetDatabase()), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Saku bridge metadata failed.", error);
    return Response.json({ error: "Saku could not read the accounts and categories." }, { status: 500 });
  }
}
