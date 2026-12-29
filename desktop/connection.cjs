// Which budget the desktop app opens: the one on this PC, or the one on the user's own Saku server.
const fs = require("node:fs");

const answerTimeout = 6000;

/** Names that only exist on the user's own network, where plain http is common. */
function isPrivateHost(hostname) {
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname) || hostname.startsWith("[") || !hostname.includes(".")
    || /\.(local|localhost|ts\.net)$/.test(hostname);
}

/** The addresses to try for what was typed, best first. Empty when it isn't an address. */
function serverAddresses(text) {
  const typed = text.trim();
  const hasProtocol = /^https?:\/\//i.test(typed);
  let url;
  try {
    url = new URL(hasProtocol ? typed : `https://${typed}`);
  } catch {
    return [];
  }
  if (!typed || url.username || url.password || (!hasProtocol && typed.includes("://"))) return [];
  if (hasProtocol) return [url.origin];
  // Over the internet, an unencrypted connection has to be asked for by typing http://.
  return isPrivateHost(url.hostname) ? [url.origin, `http://${/^[^/?#]+/.exec(typed)[0].toLowerCase()}`] : [url.origin];
}

/** Finds Saku at a typed address. Returns its `origin`, or a `problem`: "address", "unreachable", or "notSaku". */
async function findServer(text, fetch) {
  const addresses = serverAddresses(text);
  if (!addresses.length) return { problem: "address" };
  let problem = "unreachable";
  for (const origin of addresses) {
    let response;
    try {
      response = await fetch(`${origin}/manifest.json`, { cache: "no-store", signal: AbortSignal.timeout(answerTimeout) });
    } catch {
      continue;
    }
    const manifest = await response.json().catch(() => null);
    if (response.ok && manifest?.short_name === "Saku") return { origin };
    // A server that is starting or a proxy in front of a stopped one also answers.
    if (response.status < 500) problem = "notSaku";
  }
  return { problem };
}

/** The saved server address, or null for the budget on this PC. */
function readServer(file) {
  try {
    const { server } = JSON.parse(fs.readFileSync(file, "utf8"));
    return typeof server === "string" ? serverAddresses(server)[0] ?? null : null;
  } catch {
    return null;
  }
}

function saveServer(file, server) {
  fs.writeFileSync(file, JSON.stringify({ server }));
}

module.exports = { findServer, readServer, saveServer, serverAddresses };
