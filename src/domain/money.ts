import { userError } from "../i18n/errors";

export function minorUnits(value: number | bigint): number {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount)) throw userError("errors.money.safeInteger");
  return amount === 0 ? 0 : amount;
}

export function sumMoney(values: Iterable<number>): number {
  let sum = 0n;
  for (const value of values) sum += BigInt(minorUnits(value));
  return minorUnits(sum);
}

// Rupiah is written 3.400.000,50. The currency symbol decides; every other currency keeps 3,400,000.50.
export function usesDotGrouping(symbol: string) {
  return /^(rp\.?|idr)$/i.test(symbol.trim());
}

// Turns a typed rupiah number into the plain 3400000.50 form. A dot that is not a
// thousands separator is rejected, so "3.4" is never read as 3.4 or as 34.
function fromDotGrouping(text: string): string {
  if (!/^(?:(?:[1-9]\d{0,2}(?:\.\d{3})+|\d+)(?:,\d+)?|,\d+)$/.test(text)) throw userError("errors.money.dotGrouping");
  return text.replaceAll(".", "").replace(",", ".");
}

// Commas may only separate thousands, so "12,50" is never read as 1250.
function fromCommaGrouping(text: string): string {
  if (!text.includes(",")) return text;
  if (!/^\d{1,3}(?:,\d{3})+(?:\.\d*)?$/.test(text)) throw userError("errors.money.commaGrouping");
  return text.replaceAll(",", "");
}

/** Reads an amount typed into a form. Statement files use parseMoney instead. */
export function parseMoneyInput(text: string, symbol: string, decimals: number): number {
  const [, sign = "", body = ""] = /^([+-]?)(.*)$/.exec(text.trim()) ?? [];
  return parseMoney(sign + (usesDotGrouping(symbol) ? fromDotGrouping(body) : fromCommaGrouping(body)), decimals);
}

export function parseMoney(text: string, decimals: number): number {
  const parts = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(text.trim());
  if (!parts || (parts[3]?.length ?? 0) > decimals) {
    throw userError("errors.money.decimals", { decimals });
  }
  const digits = parts[2] + (parts[3] ?? "").padEnd(decimals, "0");
  return minorUnits(BigInt(parts[1] === "-" ? `-${digits}` : digits));
}

function roundDiv(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw userError("errors.money.divideZero");
  const sign = (numerator < 0n) !== (denominator < 0n) ? -1n : 1n;
  const absNum = numerator < 0n ? -numerator : numerator;
  const absDen = denominator < 0n ? -denominator : denominator;
  const quotient = absNum / absDen;
  const remainder = absNum % absDen;
  const rounded = remainder * 2n >= absDen ? quotient + 1n : quotient;
  return sign * rounded;
}

type Token =
  | { kind: "num"; value: bigint }
  | { kind: "op"; op: "+" | "-" | "*" | "/" }
  | { kind: "lparen" }
  | { kind: "rparen" };

function tokenizeMoneyExpression(text: string, decimals: number, symbol: string): Token[] {
  const dotGrouping = usesDotGrouping(symbol);
  const cleaned = text.replace(/\s+/g, "");
  if (!cleaned) throw userError("errors.money.decimals", { decimals });
  const tokens: Token[] = [];
  let index = 0;

  while (index < cleaned.length) {
    const ch = cleaned[index]!;
    if (ch === "+" || ch === "-" || ch === "*" || ch === "/") {
      tokens.push({ kind: "op", op: ch });
      index += 1;
      continue;
    }
    if (ch === "(") {
      tokens.push({ kind: "lparen" });
      index += 1;
      continue;
    }
    if (ch === ")") {
      tokens.push({ kind: "rparen" });
      index += 1;
      continue;
    }
    if (/[\d.,]/.test(ch)) {
      let end = index + 1;
      while (end < cleaned.length && /[\d.,]/.test(cleaned[end]!)) end += 1;
      const typed = cleaned.slice(index, end);
      const raw = dotGrouping ? fromDotGrouping(typed) : fromCommaGrouping(typed);
      if (raw.indexOf(".") !== raw.lastIndexOf(".")) throw userError("errors.money.invalidExpression");
      const [whole = "", frac = ""] = raw.split(".");
      if (!whole && !frac) throw userError("errors.money.invalidExpression");
      if (frac.length > decimals) {
        throw userError("errors.money.decimals", { decimals });
      }
      const digits = (whole || "0") + frac.padEnd(decimals, "0");
      tokens.push({ kind: "num", value: BigInt(digits) });
      index = end;
      continue;
    }
    throw userError("errors.money.invalidExpression");
  }
  return tokens;
}

export function parseMoneyExpression(text: string, decimals: number, symbol: string): number {
  const tokens = tokenizeMoneyExpression(text, decimals, symbol);
  const scale = 10n ** BigInt(decimals);
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpression(): bigint {
    let left = parseTerm();
    while (true) {
      const next = peek();
      if (next?.kind === "op" && (next.op === "+" || next.op === "-")) {
        consume();
        const right = parseTerm();
        left = next.op === "+" ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  function parseTerm(): bigint {
    let left = parseUnary();
    while (true) {
      const next = peek();
      if (next?.kind === "op" && (next.op === "*" || next.op === "/")) {
        consume();
        const right = parseUnary();
        if (next.op === "*") {
          left = roundDiv(left * right, scale);
        } else {
          left = roundDiv(left * scale, right);
        }
      } else {
        break;
      }
    }
    return left;
  }

  function parseUnary(): bigint {
    const next = peek();
    if (next?.kind === "op" && (next.op === "+" || next.op === "-")) {
      consume();
      const val = parseUnary();
      return next.op === "-" ? -val : val;
    }
    return parsePrimary();
  }

  function parsePrimary(): bigint {
    const next = consume();
    if (!next) throw userError("errors.money.invalidExpression");
    if (next.kind === "num") return next.value;
    if (next.kind === "lparen") {
      const value = parseExpression();
      const closing = consume();
      if (closing?.kind !== "rparen") throw userError("errors.money.closeParens");
      return value;
    }
    throw userError("errors.money.invalidExpression");
  }

  const result = parseExpression();
  if (pos < tokens.length) throw userError("errors.money.invalidExpression");
  return minorUnits(result);
}

export function tryEvaluateMoneyExpression(text: string, decimals: number, symbol: string): number | null {
  try {
    return parseMoneyExpression(text, decimals, symbol);
  } catch {
    return null;
  }
}

/** For fields where the form decides the direction (expense, payment, deposit): a typed minus sign is ignored. */
export function tryEvaluateMoneyMagnitude(text: string, decimals: number, symbol: string): number | null {
  const amount = tryEvaluateMoneyExpression(text, decimals, symbol);
  return amount === null ? null : Math.abs(amount);
}

export function formatMoney(amount: number, symbol: string, decimals: number, grouping = true): string {
  const [thousands, mark] = usesDotGrouping(symbol) ? [".", ","] : [",", "."];
  const digits = Math.abs(minorUnits(amount)).toString().padStart(decimals + 1, "0");
  const whole = decimals ? digits.slice(0, -decimals) : digits;
  const fraction = decimals ? `${mark}${digits.slice(-decimals)}` : "";
  const grouped = grouping ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, thousands) : whole;
  return `${amount < 0 ? "-" : ""}${symbol}${grouped}${fraction}`;
}

/** The value to put back into an amount field: no symbol or grouping, the currency's decimal mark. */
export function formatMoneyInput(amount: number, symbol: string, decimals: number): string {
  const plain = formatMoney(amount, "", decimals, false);
  return usesDotGrouping(symbol) ? plain.replace(".", ",") : plain;
}
