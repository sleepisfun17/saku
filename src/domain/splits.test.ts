import { describe, expect, it } from "vitest";
import { resolveSplits, storedSplitLines } from "./splits";

const resolve = (total: number | null, ...amounts: string[]) => resolveSplits(amounts.map((amount) => ({ amount })), total, "¥", 0);

describe("resolveSplits", () => {
  it("gives the first empty line what the others leave", () => {
    expect(resolve(1753, "", "300")).toEqual({ amounts: [1453, 300], restIndex: 0, problem: null });
    expect(resolve(1753, "1000", "100+200", "")).toEqual({ amounts: [1000, 300, 453], restIndex: 2, problem: null });
  });

  it("adds a refund line back to the rest", () => {
    expect(resolve(1753, "", "-247").amounts).toEqual([2000, -247]);
  });

  it("accepts fully typed amounts only when they add up", () => {
    expect(resolve(1753, "1453", "300").problem).toBeNull();
    expect(resolve(1753, "1400", "300").problem).toEqual({ kind: "left", amount: 53 });
    expect(resolve(1753, "1500", "300").problem).toEqual({ kind: "over", amount: 47 });
  });

  it.each([
    ["total", null, ["", "300"]], ["total", 0, ["", "300"]], ["invalid", 1753, ["", "abc"]],
    ["missing", 1753, ["", ""]], ["nothing", 1753, ["", "1753"]],
  ] as const)("reports %s", (kind, total, amounts) => {
    expect(resolve(total, ...amounts).problem).toEqual({ kind });
  });

  it("reports going over before an empty line", () => {
    expect(resolve(1753, "", "1800").problem).toEqual({ kind: "over", amount: 47 });
  });

  it("stays exact with decimals and dot grouping", () => {
    expect(resolveSplits([{ amount: "" }, { amount: "0,10" }], 30, "Rp", 2).amounts).toEqual([20, 10]);
  });
});

it("shows stored lines in the transaction's direction", () => {
  const lines = [{ categoryId: "tax", amount: -500, notes: "" }, { categoryId: "pay", amount: 5500, notes: "" }];
  expect(storedSplitLines(lines, 5000, "¥", 0).map(({ categoryId, amount }) => [categoryId, amount])).toEqual([["pay", "5500"], ["tax", "-500"]]);
});
