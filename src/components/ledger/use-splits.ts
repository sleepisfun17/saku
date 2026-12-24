"use client";

import { useState } from "react";
import { newSplitLines, resolveSplits, storedSplitLines, type SplitLine } from "@/domain/splits";
import { formatMoney, formatMoneyInput, minorUnits } from "@/domain/money";
import { fill } from "@/i18n";
import { useLocale } from "@/i18n/client";
import type { Entry } from "./types";

/** The split part of a transaction form, shared by the table row and the dialog. `total` ignores direction. */
export function useSplits({ entry, storedLines, total, symbol, decimals }: {
  entry?: Entry;
  storedLines: Entry[];
  total: number | null;
  symbol: string;
  decimals: number;
}) {
  const { t } = useLocale();
  const [lines, setLines] = useState<SplitLine[]>(() =>
    entry && storedLines.length > 0 ? storedSplitLines(storedLines, entry.amount, symbol, decimals) : newSplitLines(""),
  );
  // A split that was just started moves on to the first category still to be chosen.
  const [focusLine, setFocusLine] = useState<number | null>(null);
  const [attempted, setAttempted] = useState(false);
  const { amounts, restIndex, problem } = resolveSplits(lines, total, symbol, decimals);

  const money = problem && "amount" in problem ? formatMoney(problem.amount, symbol, decimals) : "";
  const message = problem ? fill(t.ledger.splitProblem[problem.kind], { amount: money }) : null;

  return {
    lines,
    setLines,
    amounts,
    restIndex,
    message,
    focusLine,
    /** Shown once saving was tried, until the amounts add up. */
    error: attempted ? message : null,
    start: (categoryId: string) => {
      setLines(newSplitLines(categoryId));
      setFocusLine(categoryId ? 1 : 0);
      setAttempted(false);
    },
    /** Adds the lines to the form, or returns false and explains why they can't be saved. */
    appendTo: (form: FormData, direction: 1 | -1) => {
      setAttempted(true);
      if (problem) return false;
      lines.forEach((line, index) => {
        form.append("splitCategory", line.categoryId);
        form.append("splitAmount", formatMoneyInput(minorUnits(amounts[index]! * direction), symbol, decimals));
        form.append("splitNotes", line.notes);
      });
      return true;
    },
  };
}

export type Splits = ReturnType<typeof useSplits>;
