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

export function formatMoney(amount: number, symbol: string, decimals: number, grouping = true): string {
  const digits = Math.abs(minorUnits(amount)).toString().padStart(decimals + 1, "0");
  const whole = decimals ? digits.slice(0, -decimals) : digits;
  const fraction = decimals ? `.${digits.slice(-decimals)}` : "";
  const grouped = grouping ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : whole;
  return `${amount < 0 ? "-" : ""}${symbol}${grouped}${fraction}`;
}
