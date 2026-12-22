import { describe, expect, it } from "vitest";
import { formatMoney, formatMoneyInput, parseMoneyExpression, parseMoneyInput, tryEvaluateMoneyExpression } from "./money";

describe("parseMoneyExpression", () => {
  it("parses plain amounts with commas, signs, and decimals", () => {
    expect(parseMoneyExpression("1,200", 0, "¥")).toBe(1200);
    expect(parseMoneyExpression("-5,000", 0, "¥")).toBe(-5000);
    expect(parseMoneyExpression("12.34", 2, "¥")).toBe(1234);
    expect(parseMoneyExpression("1,000.5", 2, "¥")).toBe(100050);
    expect(parseMoneyExpression(".50", 2, "¥")).toBe(50);
  });

  it("evaluates arithmetic with operator precedence and parentheses in exact minor units", () => {
    expect(parseMoneyExpression("100 + 200 * 3", 0, "¥")).toBe(700);
    expect(parseMoneyExpression("(100 + 200) * 3", 0, "¥")).toBe(900);
    expect(parseMoneyExpression("500 + 300 - 150", 0, "¥")).toBe(650);
    expect(parseMoneyExpression("-(400 + 150) * 2", 0, "¥")).toBe(-1100);
    expect(parseMoneyExpression("10.50 + 2.25 * 2", 2, "¥")).toBe(1500);
  });

  it("rounds division half-away-from-zero without floating point drift", () => {
    expect(parseMoneyExpression("100 / 3", 0, "¥")).toBe(33);
    expect(parseMoneyExpression("200 / 3", 0, "¥")).toBe(67);
    expect(parseMoneyExpression("10 / 3", 2, "¥")).toBe(333);
    expect(parseMoneyExpression("-100 / 3", 0, "¥")).toBe(-33);
  });

  it("rejects invalid expressions, division by zero, excessive decimals, and overflow", () => {
    expect(() => parseMoneyExpression("", 0, "¥")).toThrow();
    expect(() => parseMoneyExpression("100 / 0", 0, "¥")).toThrow(/zero/i);
    expect(() => parseMoneyExpression("(100 + 200", 0, "¥")).toThrow();
    expect(() => parseMoneyExpression("100 +", 0, "¥")).toThrow();
    expect(() => parseMoneyExpression("12.345", 2, "¥")).toThrow(/decimal/i);
    expect(() => parseMoneyExpression("999999999999999999", 0, "¥")).toThrow(/safe integer/i);
  });

  it("returns null from tryEvaluateMoneyExpression on invalid input", () => {
    expect(tryEvaluateMoneyExpression("500+300", 0, "¥")).toBe(800);
    expect(tryEvaluateMoneyExpression("500+", 0, "¥")).toBeNull();
    expect(tryEvaluateMoneyExpression("", 0, "¥")).toBeNull();
  });
});

describe("rupiah number format", () => {
  it("groups with dots for Rp and IDR, and keeps commas for other currencies", () => {
    expect(formatMoney(3_400_000, "Rp", 0)).toBe("Rp3.400.000");
    expect(formatMoney(-3_400_000, "idr", 2)).toBe("-idr34.000,00");
    expect(formatMoney(900_719_925_474_099, "Rp", 0)).toBe("Rp900.719.925.474.099");
    expect(formatMoney(5, "Rp", 2)).toBe("Rp0,05");
    expect(formatMoney(3_400_000, "¥", 0)).toBe("¥3,400,000");
    expect(formatMoney(-123_456, "$", 2)).toBe("-$1,234.56");
    expect(formatMoneyInput(-123_456, "Rp", 2)).toBe("-1234,56");
    expect(formatMoneyInput(-123_456, "$", 2)).toBe("-1234.56");
  });

  it("reads typed rupiah as it is displayed", () => {
    expect(parseMoneyInput("3.400.000", "Rp", 0)).toBe(3_400_000);
    expect(parseMoneyInput("3400000", "Rp", 0)).toBe(3_400_000);
    expect(parseMoneyInput("-3.400.000,5", "Rp", 2)).toBe(-340_000_050);
    expect(parseMoneyInput("900.719.925.474.099", "Rp", 0)).toBe(900_719_925_474_099);
    expect(parseMoneyExpression("3.400.000 + 1.000 * 2", 0, "Rp")).toBe(3_402_000);
    expect(parseMoneyExpression("1.000,50 / 2", 2, "Rp")).toBe(50_025);
  });

  it("rejects a dot or comma that could mean something else", () => {
    for (const text of ["3.4", "3.40", "0.500", "34.00.000", "3,400,000", "3,400.00", "1.000."]) {
      expect(() => parseMoneyInput(text, "Rp", 0), text).toThrow();
      expect(() => parseMoneyExpression(text, 2, "Rp"), text).toThrow();
    }
  });

  it("accepts commas only as thousands separators in other currencies", () => {
    expect(parseMoneyInput("1234.56", "$", 2)).toBe(123_456);
    expect(parseMoneyInput("1,234", "$", 2)).toBe(123_400);
    expect(parseMoneyInput("-1,234.5", "$", 2)).toBe(-123_450);
    expect(parseMoneyExpression("1,250 + 0.50", 2, "$")).toBe(125_050);
    for (const text of ["12,50", "1,2", "12,5000", "1234,567", "1,", ",50"]) {
      expect(() => parseMoneyInput(text, "$", 2), text).toThrow(/dot for decimals/);
      expect(() => parseMoneyExpression(text, 2, "$"), text).toThrow(/dot for decimals/);
    }
    expect(parseMoneyExpression("3,400,000", 0, "¥")).toBe(3_400_000);
    expect(() => parseMoneyExpression("3.400.000", 0, "¥")).toThrow();
  });
});
