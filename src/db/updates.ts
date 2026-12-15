import { readFileSync } from "node:fs";
import { join } from "node:path";

export function readCurrentVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), "desktop", "package.json"), "utf8")) as { version?: string };
    if (pkg.version) return pkg.version;
  } catch {
    // Fallback if desktop/package.json is not present in standalone dir
  }
  try {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as { version?: string };
    if (pkg.version) return pkg.version;
  } catch {
    // Ignore
  }
  return "0.2.8";
}
