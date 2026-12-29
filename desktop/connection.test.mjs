import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import connection from "./connection.cjs";

const { findServer, readServer, saveServer, serverAddresses } = connection;
const saku = () => Response.json({ short_name: "Saku" });

it.each([
  ["https://home.tail1.ts.net:7443/ledger?page=2", ["https://home.tail1.ts.net:7443"]],
  ["HTTP://Home:7140", ["http://home:7140"]],
  [" home:7140 ", ["https://home:7140", "http://home:7140"]],
  ["192.168.1.10:7140/", ["https://192.168.1.10:7140", "http://192.168.1.10:7140"]],
  ["home.tail1.ts.net", ["https://home.tail1.ts.net", "http://home.tail1.ts.net"]],
  ["budget.example.com", ["https://budget.example.com"]],
  ["", []], ["my server", []], ["ftp://home", []], ["file:///C:/x", []], ["javascript:alert(1)", []], ["https://me:secret@home", []],
])("reads the address %j", (typed, expected) => expect(serverAddresses(typed)).toEqual(expected));

it("finds Saku, falling back to http on a private network", async () => {
  const asked = [];
  const fetch = async (url) => { asked.push(url); if (url.startsWith("https:")) throw new TypeError("refused"); return saku(); };
  expect(await findServer("home:7140", fetch)).toEqual({ origin: "http://home:7140" });
  expect(asked).toEqual(["https://home:7140/manifest.json", "http://home:7140/manifest.json"]);
});

it.each([
  ["address", "not an address", saku],
  ["unreachable", "home", () => { throw new TypeError("refused"); }],
  ["unreachable", "home", () => new Response("Bad gateway", { status: 502 })],
  ["notSaku", "home", () => new Response("<html>")],
  ["notSaku", "home", () => Response.json({ short_name: "PantryPulse" })],
])("reports %s", async (problem, typed, answer) => {
  expect(await findServer(typed, async () => answer())).toEqual({ problem });
});

it("remembers the server, and falls back to this PC when the file is missing or damaged", () => {
  const folder = mkdtempSync(join(tmpdir(), "saku-connection-"));
  const file = join(folder, "connection.json");
  try {
    expect(readServer(file)).toBeNull();
    saveServer(file, "https://home:7443");
    expect(readServer(file)).toBe("https://home:7443");
    saveServer(file, null);
    expect(readServer(file)).toBeNull();
    for (const text of ["{", "null", '{"server":5}', '{"server":"javascript:alert(1)"}']) {
      writeFileSync(file, text);
      expect(readServer(file)).toBeNull();
    }
  } finally {
    rmSync(folder, { recursive: true });
  }
});
