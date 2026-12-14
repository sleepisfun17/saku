import { NextResponse } from "next/server";
import { readCurrentVersion } from "@/db/updates";
import { compareVersions, type UpdateCheckResult } from "@/domain/updates";

export const runtime = "nodejs";

const REPO = "sleepisfun17/saku";
const LATEST_API = `https://api.github.com/repos/${REPO}/releases/latest`;
const RELEASES_URL = `https://github.com/${REPO}/releases`;

export async function GET() {
  const currentVersion = readCurrentVersion();
  try {
    const res = await fetch(LATEST_API, {
      headers: { accept: "application/vnd.github+json", "user-agent": "Saku-app" },
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!res.ok) {
      return NextResponse.json<UpdateCheckResult>({ status: "error", currentVersion });
    }
    const data = (await res.json()) as { tag_name?: string; html_url?: string };
    const latestVersion = String(data.tag_name ?? "").replace(/^v/, "");
    const releaseUrl =
      typeof data.html_url === "string" && data.html_url.startsWith(`${RELEASES_URL}/`)
        ? data.html_url
        : `${RELEASES_URL}/latest`;

    if (!latestVersion || compareVersions(latestVersion, currentVersion) <= 0) {
      return NextResponse.json<UpdateCheckResult>({
        status: "up_to_date",
        currentVersion,
        latestVersion: latestVersion || currentVersion,
        releaseUrl,
      });
    }

    return NextResponse.json<UpdateCheckResult>({
      status: "update_available",
      currentVersion,
      latestVersion,
      releaseUrl,
    });
  } catch {
    return NextResponse.json<UpdateCheckResult>({ status: "error", currentVersion });
  }
}
