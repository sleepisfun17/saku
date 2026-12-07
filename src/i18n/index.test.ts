import { describe, expect, it } from "vitest";
import { dictionaries, normalizeLocale } from ".";

function collectKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return collectKeys(value as Record<string, unknown>, path);
    }
    return [path];
  });
}

describe("i18n dictionaries", () => {
  it("normalizes locale values safely", () => {
    expect(normalizeLocale("id")).toBe("id");
    expect(normalizeLocale("en")).toBe("en");
    expect(normalizeLocale("fr")).toBe("en");
    expect(normalizeLocale(undefined)).toBe("en");
  });

  it("keeps 100% key parity and non-empty strings between EN and ID", () => {
    const enKeys = collectKeys(dictionaries.en).sort();
    const idKeys = collectKeys(dictionaries.id).sort();
    expect(idKeys).toEqual(enKeys);

    for (const key of enKeys) {
      const enVal = key.split(".").reduce<unknown>((acc, part) => (acc as Record<string, unknown>)[part], dictionaries.en);
      const idVal = key.split(".").reduce<unknown>((acc, part) => (acc as Record<string, unknown>)[part], dictionaries.id);
      expect(typeof enVal).toBe("string");
      expect(typeof idVal).toBe("string");
      expect((enVal as string).trim().length).toBeGreaterThan(0);
      expect((idVal as string).trim().length).toBeGreaterThan(0);
    }
  });
});
