import { describe, expect, it } from "vitest";
import { compareVersions, parseVersion } from "./updates";

describe("updates", () => {
  it("parses x.y.z versions with or without v prefix", () => {
    expect(parseVersion("v0.2.3")).toEqual([0, 2, 3]);
    expect(parseVersion("0.2.4")).toEqual([0, 2, 4]);
    expect(parseVersion("invalid")).toBeNull();
  });

  it("compares versions accurately", () => {
    expect(compareVersions("0.2.4", "0.2.3")).toBeGreaterThan(0);
    expect(compareVersions("v0.2.3", "0.2.3")).toBe(0);
    expect(compareVersions("0.2.2", "0.2.3")).toBeLessThan(0);
  });
});
