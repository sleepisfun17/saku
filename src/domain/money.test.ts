import { describe, expect, it } from "vitest";
import { parseMoneyExpression, tryEvaluateMoneyExpression } from "./money";

describe("parseMoneyExpression", () => {
  it("parses plain amounts with commas, signs, and decimals", () => {
    expect(parseMoneyExpression("1,200", 0)).toBe(1200);
    expect(parseMoneyExpression("-5,000", 0)).toBe(-5000);
    expect(parseMoneyExpression("12.34", 2)).toBe(1234);
    expect(parseMoneyExpression("1,000.5", 2)).toBe(100050);
    expect(parseMoneyExpression(".50", 2)).toBe(50);
  });

  it("evaluates arithmetic with operator precedence and parentheses in exact minor units", () => {
    expect(parseMoneyExpression("100 + 200 * 3", 0)).toBe(700);
    expect(parseMoneyExpression("(100 + 200) * 3", 0)).toBe(900);
    expect(parseMoneyExpression("500 + 300 - 150", 0)).toBe(650);
    expect(parseMoneyExpression("-(400 + 150) * 2", 0)).toBe(-1100);
    expect(parseMoneyExpression("10.50 + 2.25 * 2", 2)).toBe(1500);
  });

  it("rounds division half-away-from-zero without floating point drift", () => {
    expect(parseMoneyExpression("100 / 3", 0)).toBe(33);
    expect(parseMoneyExpression("200 / 3", 0)).toBe(67);
    expect(parseMoneyExpression("10 / 3", 2)).toBe(333);
    expect(parseMoneyExpression("-100 / 3", 0)).toBe(-33);
  });

  it("rejects invalid expressions, division by zero, excessive decimals, and overflow", () => {
    expect(() => parseMoneyExpression("", 0)).toThrow();
    expect(() => parseMoneyExpression("100 / 0", 0)).toThrow(/zero/i);
    expect(() => parseMoneyExpression("(100 + 200", 0)).toThrow();
    expect(() => parseMoneyExpression("100 +", 0)).toThrow();
    expect(() => parseMoneyExpression("12.345", 2)).toThrow(/decimal/i);
    expect(() => parseMoneyExpression("999999999999999999", 0)).toThrow(/safe integer/i);
  });

  it("returns null from tryEvaluateMoneyExpression on invalid input", () => {
    expect(tryEvaluateMoneyExpression("500+300", 0)).toBe(800);
    expect(tryEvaluateMoneyExpression("500+", 0)).toBeNull();
    expect(tryEvaluateMoneyExpression("", 0)).toBeNull();
  });
});
