import { describe, expect, it } from "vitest";
import { isAllowedHost, isSameOrigin } from "./requestOrigin";

describe("request host check", () => {
  it("accepts local, LAN, and Tailscale addresses without configuration", () => {
    for (const host of ["localhost:3211", "127.0.0.1:7140", "192.168.1.10:7140", "[::1]:3211", "my-server", "MY-SERVER:7140",
      "my-server.local", "my-server.tail1234.ts.net", "my-server.tail1234.ts.net.:443"]) {
      expect(isAllowedHost(host), host).toBe(true);
    }
  });

  it("rejects public names, lookalikes, and missing hosts", () => {
    for (const host of [null, "", ":3211", "evil.example", "evil.example:3211", "127.0.0.1.evil.example", "localhost.evil.example",
      "ts.net.evil.example", "evilts.net", "[::1", "[evil.example]"]) {
      expect(isAllowedHost(host), String(host)).toBe(false);
    }
  });

  it("accepts only the exact names listed in SAKU_ALLOWED_HOSTS", () => {
    const allowed = "budget.example.com, Other.example:8443";
    expect(isAllowedHost("budget.example.com", allowed)).toBe(true);
    expect(isAllowedHost("Budget.Example.com:443", allowed)).toBe(true);
    expect(isAllowedHost("other.example", allowed)).toBe(true);
    expect(isAllowedHost("sub.budget.example.com", allowed)).toBe(false);
  });
});

describe("request origin check", () => {
  it("requires the origin to match the host when a browser sends one", () => {
    expect(isSameOrigin(null, "localhost:3211")).toBe(true);
    expect(isSameOrigin("http://localhost:3211", "localhost:3211")).toBe(true);
    expect(isSameOrigin("https://saku.tail1234.ts.net", "saku.tail1234.ts.net")).toBe(true);
    for (const origin of ["null", "http://evil.example", "http://localhost:3000", "http://localhost:3211.evil.example"]) {
      expect(isSameOrigin(origin, "localhost:3211"), origin).toBe(false);
    }
    expect(isSameOrigin("http://localhost:3211", null)).toBe(false);
  });
});
