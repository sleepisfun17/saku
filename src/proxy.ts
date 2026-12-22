import { NextResponse, type NextRequest } from "next/server";
import { isAllowedHost, isSameOrigin } from "@/domain/requestOrigin";
import { getMessages, localeCookieKey, normalizeLocale } from "@/i18n";

// Runs before every page, API route, server action, and static file. Next checks server action origins itself.
export function proxy(request: NextRequest) {
  const host = request.headers.get("host");
  const { errors } = getMessages(normalizeLocale(request.cookies.get(localeCookieKey)?.value));
  if (!isAllowedHost(host, process.env.SAKU_ALLOWED_HOSTS)) {
    return new NextResponse(errors.generic.unknownHost, { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  const isApiWrite = request.nextUrl.pathname.startsWith("/api/") && !["GET", "HEAD"].includes(request.method);
  if (isApiWrite && !isSameOrigin(request.headers.get("origin"), host)) {
    return NextResponse.json({ error: errors.upload.wrongOrigin }, { status: 403 });
  }
  return NextResponse.next();
}
