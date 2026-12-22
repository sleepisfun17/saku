// Public DNS can't point these names at someone else's machine, so they are safe without configuration.
const privateSuffixes = [".localhost", ".local", ".ts.net"];

function hostname(host: string) {
  const value = host.trim().toLowerCase();
  const name = value.startsWith("[") ? value.slice(0, value.indexOf("]") + 1) : value.split(":", 1)[0];
  return name.replace(/\.$/, "");
}

/**
 * Blocks DNS rebinding: a website that points its own domain at this server would otherwise count as same-origin.
 * That needs a public domain name, so IP addresses, single-word names, and private suffixes are accepted.
 * Any other name must be listed in SAKU_ALLOWED_HOSTS.
 */
export function isAllowedHost(host: string | null, allowedHosts = "") {
  const name = hostname(host ?? "");
  if (!name) return false;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(name) || /^\[[\da-f:.]+\]$/.test(name)) return true;
  if (/^[a-z\d_-]+$/.test(name) || privateSuffixes.some((suffix) => name.endsWith(suffix))) return true;
  return allowedHosts.split(/[\s,]+/).filter(Boolean).some((allowed) => hostname(allowed) === name);
}

/** Browsers send Origin with every cross-site write. Other clients may leave it out. */
export function isSameOrigin(origin: string | null, host: string | null) {
  if (origin === null) return true;
  if (!host) return false;
  return ["http", "https"].some((protocol) => origin.toLowerCase() === `${protocol}://${host.toLowerCase()}`);
}
