export function parseVersion(version: string): [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(version).trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** Positive when `a` is newer than `b`; 0 when equal or either is not x.y.z. */
export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return 0;
  for (let i = 0; i < 3; i++) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return 0;
}

export type UpdateCheckResult =
  | { status: "up_to_date"; currentVersion: string; latestVersion: string; releaseUrl: string }
  | { status: "update_available"; currentVersion: string; latestVersion: string; releaseUrl: string }
  | { status: "error"; currentVersion: string };
