import { timingSafeEqual } from "node:crypto";

/** Returns the response that refuses the request, or null when its bearer token is valid. */
export function refuseBridgeRequest(request: Request): Response | null {
  const token = process.env.SAKU_BRIDGE_TOKEN;
  if (!token) return Response.json({ error: "Bridge is not configured" }, { status: 503 });
  const expected = Buffer.from(`Bearer ${token}`);
  const received = Buffer.from(request.headers.get("authorization") ?? "");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}
