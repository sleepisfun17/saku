import { describe, expect, it } from "vitest";
import { guide } from "./guide";

describe("guide content", () => {
  it("has the same structure and non-empty text in English and Indonesian", () => {
    const shape = (value: unknown): unknown => Array.isArray(value) ? value.map(shape)
      : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shape(item)]))
      : typeof value === "string" && value.trim() ? "text" : "empty";
    const english = shape(guide.en);
    expect(JSON.stringify(english)).not.toContain("empty");
    expect(JSON.stringify(shape(guide.id))).not.toContain("empty");
    expect(shape(guide.id)).toEqual(english);
  });
});
