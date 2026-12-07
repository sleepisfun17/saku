export function minorUnits(value: number | bigint): number {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount)) throw new RangeError("Money must be a safe integer in minor units.");
  return amount === 0 ? 0 : amount;
}

export function sumMoney(values: Iterable<number>): number {
  let sum = 0n;
  for (const value of values) sum += BigInt(minorUnits(value));
  return minorUnits(sum);
}

export function parseMoney(text: string, decimals: number): number {
  const parts = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(text.trim());
  if (!parts || (parts[3]?.length ?? 0) > decimals) {
    throw new RangeError(`Enter an amount with up to ${decimals} decimal places.`);
  }
  const digits = parts[2] + (parts[3] ?? "").padEnd(decimals, "0");
  return minorUnits(BigInt(parts[1] === "-" ? `-${digits}` : digits));
}

function roundDiv(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new RangeError("Cannot divide by zero.");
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

function tokenizeMoneyExpression(text: string, decimals: number): Token[] {
  const cleaned = text.replace(/[\s,]+/g, "");
  if (!cleaned) throw new RangeError(`Enter an amount with up to ${decimals} decimal places.`);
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
    if ((ch >= "0" && ch <= "9") || ch === ".") {
      let end = index;
      let dots = 0;
      while (end < cleaned.length) {
        const c = cleaned[end]!;
        if (c === ".") {
          dots += 1;
          if (dots > 1) throw new RangeError(`Enter a valid amount expression.`);
          end += 1;
        } else if (c >= "0" && c <= "9") {
          end += 1;
        } else {
          break;
        }
      }
      const raw = cleaned.slice(index, end);
      const [whole = "", frac = ""] = raw.split(".");
      if (!whole && !frac) throw new RangeError(`Enter a valid amount expression.`);
      if (frac.length > decimals) {
        throw new RangeError(`Enter an amount with up to ${decimals} decimal places.`);
      }
      const digits = (whole || "0") + frac.padEnd(decimals, "0");
      tokens.push({ kind: "num", value: BigInt(digits) });
      index = end;
      continue;
    }
    throw new RangeError(`Enter a valid amount expression.`);
  }
  return tokens;
}

export function parseMoneyExpression(text: string, decimals: number): number {
  const tokens = tokenizeMoneyExpression(text, decimals);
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
    if (!next) throw new RangeError("Enter a valid amount expression.");
    if (next.kind === "num") return next.value;
    if (next.kind === "lparen") {
      const value = parseExpression();
      const closing = consume();
      if (closing?.kind !== "rparen") throw new RangeError("Close all parentheses in the amount.");
      return value;
    }
    throw new RangeError("Enter a valid amount expression.");
  }

  const result = parseExpression();
  if (pos < tokens.length) throw new RangeError("Enter a valid amount expression.");
  return minorUnits(result);
}

export function tryEvaluateMoneyExpression(text: string, decimals: number): number | null {
  try {
    return parseMoneyExpression(text, decimals);
  } catch {
    return null;
  }
}

export function formatMoney(amount: number, symbol: string, decimals: number, grouping = true): string {
  const digits = Math.abs(minorUnits(amount)).toString().padStart(decimals + 1, "0");
  const whole = decimals ? digits.slice(0, -decimals) : digits;
  const fraction = decimals ? `.${digits.slice(-decimals)}` : "";
  const grouped = grouping ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : whole;
  return `${amount < 0 ? "-" : ""}${symbol}${grouped}${fraction}`;
}
