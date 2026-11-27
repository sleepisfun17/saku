import { assertDate } from "./cycleEngine";
import { parseMoney, sumMoney } from "./money";

export const statementSizeLimit = 2 * 1024 * 1024;
export type StatementEntry = { date: string; amount: number; payee: string; memo: string; sourceId?: string };

function csvRows(source: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (char === '"' && (quoted || !cell)) {
      if (quoted && source[index + 1] === '"') { cell += '"'; index++; }
      else quoted = !quoted;
    } else if (!quoted && char === ",") {
      row.push(cell);
      cell = "";
    } else if (!quoted && (char === "\r" || char === "\n")) {
      row.push(cell);
      if (row.some((field) => field.trim())) rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (quoted) throw new RangeError("A quoted CSV field is incomplete.");
  row.push(cell);
  if (row.some((field) => field.trim())) rows.push(row);
  return rows;
}

function statementAmount(raw: string, decimals: number) {
  const value = raw.trim().replace(/^\((.+)\)$/, "-$1").replace(/^([+-]?)\./, (_, sign: string) => `${sign}0.`)
    .replace(/^[+-]?\d{1,3}(?:,\d{3})+(?=\.|$)/, (whole) => whole.replaceAll(",", ""));
  const [whole, fraction] = value.split(".");
  return parseMoney(fraction && /^\d+$/.test(fraction) && value.indexOf(".") === value.lastIndexOf(".")
    && fraction.length > decimals && /^0+$/.test(fraction.slice(decimals))
    ? `${whole}${decimals ? `.${fraction.slice(0, decimals)}` : ""}` : value, decimals);
}

function readCsv(source: string, decimals: number): StatementEntry[] {
  const [head, ...rows] = csvRows(source);
  if (!head) return [];
  const headers = head.map((name) => name.toLowerCase().trim().replace(/[^a-z0-9]/g, ""));
  const index = (...keys: string[]) => headers.findIndex((name) => keys.includes(name));
  const date = index("date", "transactiondate", "posteddate", "postingdate");
  const amount = index("amount", "transactionamount");
  const debit = index("debit", "withdrawal");
  const credit = index("credit", "deposit");
  const payee = index("payee", "description", "name", "merchant");
  const memo = index("memo", "notes", "reference");
  const id = index("id", "transactionid", "fitid");
  if (date < 0 || (amount < 0 && debit < 0 && credit < 0)) {
    throw new RangeError("CSV needs a Date header and either Amount or Debit/Credit headers.");
  }
  return rows.map((row, rowIndex) => {
    const get = (field: number) => row[field]?.trim() ?? "";
    const read = (field: number) => get(field) ? statementAmount(get(field), decimals) : 0;
    try {
      if (amount < 0 && !get(debit) && !get(credit)) throw new RangeError("Enter a debit or credit amount.");
      return { date: assertDate(get(date)), amount: amount >= 0 ? statementAmount(get(amount), decimals)
        : sumMoney([Math.abs(read(credit)), -Math.abs(read(debit))]), payee: get(payee), memo: get(memo), sourceId: get(id) || undefined };
    } catch (error) {
      throw new RangeError(`CSV record ${rowIndex + 2}: ${error instanceof Error ? error.message : "Invalid value."}`);
    }
  });
}

function readOfx(source: string, decimals: number): StatementEntry[] {
  if ((source.match(/<BANKTRANLIST\b[^>]*>/gi)?.length ?? 0) > 1) throw new RangeError("Choose an OFX or QFX file for one account.");
  // OFX 1.x uses unclosed leaf tags. OFX 2.x closes those tags.
  return Array.from(source.matchAll(/<STMTTRN\b[^>]*>([\s\S]*?)<\/STMTTRN>/gi), ([, entry]) => {
    const get = (tag: string) => new RegExp(`<${tag}>([^<\\r\\n]*)`, "i").exec(entry)?.[1]?.trim() ?? "";
    const date = get("DTPOSTED");
    if (!/^\d{8}/.test(date)) throw new RangeError("An OFX or QFX transaction is missing its posted date.");
    const decode = (value: string) => value.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) =>
      ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[name] ?? "");
    return { date: assertDate(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`),
      amount: statementAmount(get("TRNAMT"), decimals), payee: decode(get("NAME")), memo: decode(get("MEMO")), sourceId: get("FITID") || undefined };
  });
}

export function readBankStatement(source: string, decimals: number): StatementEntry[] {
  const rows = /<OFX\b/i.test(source) ? readOfx(source, decimals) : readCsv(source.replace(/^\uFEFF/, ""), decimals);
  if (!rows.length || rows.length > 2500) throw new RangeError("Choose a statement with 1 to 2,500 transactions.");
  return rows;
}
