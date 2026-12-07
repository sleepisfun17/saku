import { describe, expect, it } from "vitest";
import { parseMoney } from "../domain/money";
import { dictionaries, normalizeLocale } from ".";
import { localizeError, userError } from "./errors";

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

describe("localized errors", () => {
  const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
  const leaves = (obj: Record<string, unknown>, prefix = ""): [string, string][] => Object.entries(obj).flatMap(([key, value]) =>
    typeof value === "string" ? [[`${prefix}${key}`, value] as [string, string]] : leaves(value as Record<string, unknown>, `${prefix}${key}.`));

  it("uses identical placeholders in every errors entry", () => {
    const en = new Map(leaves(dictionaries.en.errors));
    const id = new Map(leaves(dictionaries.id.errors));
    expect([...id.keys()].sort()).toEqual([...en.keys()].sort());
    for (const [key, text] of en) expect(placeholders(id.get(key)!), key).toEqual(placeholders(text));
  });

  it("renders UserError in both languages while keeping the English message", () => {
    const error = userError("errors.money.decimals", { decimals: 2 });
    expect(error).toBeInstanceOf(RangeError);
    expect(error.message).toBe("Enter an amount with up to 2 decimal places.");
    expect(localizeError(error, "en")).toBe(error.message);
    expect(localizeError(error, "id")).toBe("Masukkan jumlah dengan maksimal 2 angka desimal.");
    expect(localizeError(new RangeError("Plain"), "id")).toBe("Plain");
    expect(localizeError(new Error("secret"), "id")).toBe(dictionaries.id.errors.generic.notSaved);
  });

  it("localizes nested errors recursively", () => {
    expect(() => parseMoney("1.234", 2)).toThrow(/up to 2 decimal places/);
    const row = userError("errors.statement.csvRecord", { row: 3, reason: userError("errors.statement.csvAmount") });
    expect(row.message).toBe("CSV record 3: Enter a debit or credit amount.");
    expect(localizeError(row, "id")).toBe("Baris CSV 3: Masukkan jumlah debit atau kredit.");
  });
});
