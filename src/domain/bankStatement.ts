import { assertDate } from "./cycleEngine";
import { parseMoney, sumMoney, usesDotGrouping } from "./money";
import { UserError, userError } from "../i18n/errors";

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
  if (quoted) throw userError("errors.statement.csvQuote");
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

// Rupiah banks write 3.000 or 3.000,50. Elsewhere 3.000 could be three or three thousand, so refuse to guess.
function csvAmount(raw: string, decimals: number, symbol: string) {
  const value = raw.trim().replace(/^\((.+)\)$/, "-$1");
  if (usesDotGrouping(symbol)) {
    return statementAmount(/^[+-]?(?:\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+,\d{1,2})$/.test(value)
      ? value.replaceAll(".", "").replace(",", ".") : value, decimals);
  }
  if (/^[+-]?[1-9]\d{0,2}\.\d{3}$/.test(value)) throw userError("errors.money.decimals", { decimals });
  return statementAmount(value, decimals);
}

function readCsv(source: string, decimals: number, symbol: string): StatementEntry[] {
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
    throw userError("errors.statement.csvHeaders");
  }
  return rows.map((row, rowIndex) => {
    const get = (field: number) => row[field]?.trim() ?? "";
    const read = (field: number) => get(field) ? csvAmount(get(field), decimals, symbol) : 0;
    try {
      if (amount < 0 && !get(debit) && !get(credit)) throw userError("errors.statement.csvAmount");
      return { date: assertDate(get(date)), amount: amount >= 0 ? csvAmount(get(amount), decimals, symbol)
        : sumMoney([Math.abs(read(credit)), -Math.abs(read(debit))]), payee: get(payee), memo: get(memo), sourceId: get(id) || undefined };
    } catch (error) {
      throw userError("errors.statement.csvRecord", { row: rowIndex + 2,
        reason: error instanceof UserError ? error : error instanceof Error ? error.message : userError("errors.statement.invalidValue") });
    }
  });
}

function readOfx(source: string, decimals: number): StatementEntry[] {
  if ((source.match(/<BANKTRANLIST\b[^>]*>/gi)?.length ?? 0) > 1) throw userError("errors.statement.ofxOneAccount");
  // OFX 1.x uses unclosed leaf tags. OFX 2.x closes those tags.
  return Array.from(source.matchAll(/<STMTTRN\b[^>]*>([\s\S]*?)<\/STMTTRN>/gi), ([, entry]) => {
    const get = (tag: string) => new RegExp(`<${tag}>([^<\\r\\n]*)`, "i").exec(entry)?.[1]?.trim() ?? "";
    const date = get("DTPOSTED");
    if (!/^\d{8}/.test(date)) throw userError("errors.statement.ofxDate");
    const decode = (value: string) => value.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) =>
      ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[name] ?? "");
    return { date: assertDate(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`),
      amount: statementAmount(get("TRNAMT"), decimals), payee: decode(get("NAME")), memo: decode(get("MEMO")), sourceId: get("FITID") || undefined };
  });
}

export function readBankStatement(source: string, decimals: number, symbol: string): StatementEntry[] {
  const rows = /<OFX\b/i.test(source) ? readOfx(source, decimals) : readCsv(source.replace(/^\uFEFF/, ""), decimals, symbol);
  if (!rows.length || rows.length > 2500) throw userError("errors.statement.count");
  return rows;
}
