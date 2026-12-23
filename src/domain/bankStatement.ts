import { assertDate } from "./cycleEngine";
import type { DateFormat } from "./dateFormat";
import { parseMoney, sumMoney, usesDotGrouping } from "./money";
import { statementDateReader } from "./statementDate";
import { UserError, userError } from "../i18n/errors";

export const statementSizeLimit = 2 * 1024 * 1024;
export type StatementEntry = { date: string; amount: number; payee: string; memo: string; sourceId?: string };

function csvRows(source: string, delimiter: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (char === '"' && (quoted || !cell)) {
      if (quoted && source[index + 1] === '"') { cell += '"'; index++; }
      else quoted = !quoted;
    } else if (!quoted && char === delimiter) {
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

// Drops currency signs and codes, and turns (500), 500-, and 500 DB into -500.
function plainAmount(raw: string) {
  const text = raw.normalize("NFKC").replace(/[\u2212\u2013]/g, "-").trim();
  const [, body, side = ""] = /^(.*?\d.*?)\s*(db|dr|cr)?$/i.exec(text) ?? [, text];
  const value = body!.replace(/^([+-]?)\s*(?:[A-Z]{3}|Rp\.?|\p{Sc})\s*(?=[\d+-])/iu, "$1").replace(/\s*(?:[A-Z]{3}|円|\p{Sc})$/iu, "")
    .replace(/(?<=\d)[\s'](?=\d{3})/g, "").trim();
  const negative = /^\((.+)\)$/.exec(value)?.[1] ?? /^([^-].*)-$/.exec(value)?.[1] ?? (/^d[br]$/i.test(side) ? value.replace(/^-/, "") : undefined);
  return negative === undefined ? value : `-${negative.replace(/^\p{Sc}/u, "")}`;
}

// Rupiah banks write 3.000 or 3.000,50. Elsewhere 3.000 could be three or three thousand, so refuse to guess.
function csvAmount(raw: string, decimals: number, symbol: string) {
  const value = plainAmount(raw);
  if (usesDotGrouping(symbol)) {
    return statementAmount(/^[+-]?(?:\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+,\d{1,2})$/.test(value)
      ? value.replaceAll(".", "").replace(",", ".") : value, decimals);
  }
  // One or two digits after a final comma can only be decimals, as in 1.234,50.
  if (/^[+-]?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{1,2}$/.test(value)) return statementAmount(value.replaceAll(".", "").replace(",", "."), decimals);
  if (/^[+-]?[1-9]\d{0,2}\.\d{3}$/.test(value)) throw userError("errors.money.decimals", { decimals });
  return statementAmount(value, decimals);
}

// Matched after lowercasing and dropping spaces, punctuation, and anything in brackets, such as "Amount (JPY)".
// Names that card issuers use for unsigned charges, like 利用金額, are left out so spending is never read as income.
const csvColumns = {
  date: ["date", "transactiondate", "posteddate", "postingdate", "bookingdate", "tanggal", "tanggaltransaksi", "tgl", "tgltransaksi",
    "日付", "取引日", "お取引日", "年月日", "取扱日", "お取扱日"],
  amount: ["amount", "transactionamount", "jumlah", "nominal", "入出金額", "入出金"],
  debit: ["debit", "debitamount", "debet", "withdrawal", "withdrawals", "moneyout", "paidout", "出金", "出金額", "出金金額", "引出額", "お引出し", "お引き出し", "支払金額", "お支払金額"],
  credit: ["credit", "creditamount", "kredit", "deposit", "deposits", "moneyin", "paidin", "入金", "入金額", "入金金額", "預入額", "お預入れ", "お預け入れ", "預り金額", "お預り金額"],
  payee: ["payee", "description", "name", "merchant", "transactiondescription", "details", "narrative", "keterangan", "deskripsi", "摘要", "内容", "取引内容", "お取引内容", "お取り扱い内容"],
  memo: ["memo", "notes", "reference", "catatan", "referensi", "berita", "摘要内容", "メモ", "備考"],
  id: ["id", "transactionid", "fitid"],
  side: ["dbcr", "drcr", "crdb", "crdr", "debitcredit", "creditdebit", "debetkredit"],
} as const;
type CsvColumns = Record<keyof typeof csvColumns, number>;

const headerName = (name: string) => name.normalize("NFKC").toLowerCase().replace(/\([^)]*\)/g, "").replace(/[^\p{L}\p{N}]/gu, "");

function csvHeader(row: readonly string[]): CsvColumns | null {
  const names = row.map(headerName);
  const columns = Object.fromEntries(Object.entries(csvColumns).map(([key, aliases]) =>
    [key, names.findIndex((name) => (aliases as readonly string[]).includes(name))])) as CsvColumns;
  return columns.date >= 0 && (columns.amount >= 0 || columns.debit >= 0 || columns.credit >= 0) ? columns : null;
}

/** Finds the header row, which many banks put below a few lines about the account. */
function csvTable(source: string) {
  let failure: unknown;
  for (const delimiter of [",", ";", "\t"]) {
    try {
      const rows = csvRows(source, delimiter);
      for (const [index, row] of rows.slice(0, 30).entries()) {
        const columns = csvHeader(row);
        if (columns) return { columns, rows: rows.slice(index + 1), firstRow: index + 2 };
      }
    } catch (error) { failure ??= error; }
  }
  throw failure ?? userError("errors.statement.csvHeaders");
}

function readCsv(source: string, decimals: number, symbol: string, format?: DateFormat): StatementEntry[] {
  if (!source.trim()) return [];
  const { columns, rows, firstRow } = csvTable(source);
  const { date, amount, debit, credit, payee, memo, id, side } = columns;
  const readDate = statementDateReader(rows.map((row) => row[date] ?? ""), format, usesDotGrouping(symbol));
  return rows.flatMap((row, rowIndex) => {
    const get = (field: number) => row[field]?.trim() ?? "";
    const read = (field: number) => get(field) ? csvAmount(get(field), decimals, symbol) : 0;
    // Closing lines such as "Total rows: 12" have neither a date nor an amount.
    if (!/^\d/.test(get(date)) && !get(amount) && !get(debit) && !get(credit)) return [];
    try {
      if (amount < 0 && !get(debit) && !get(credit)) throw userError("errors.statement.csvAmount");
      const signed = amount >= 0 ? csvAmount(get(amount), decimals, symbol)
        : sumMoney([Math.abs(read(credit)), -Math.abs(read(debit))]);
      return [{ date: readDate(get(date)), amount: /^(?:d|db|dr|debit|debet)$/i.test(get(side)) ? -Math.abs(signed) : signed,
        payee: get(payee), memo: get(memo), sourceId: get(id) || undefined }];
    } catch (error) {
      throw userError("errors.statement.csvRecord", { row: rowIndex + firstRow,
        reason: error instanceof UserError ? error : error instanceof Error ? error.message : userError("errors.statement.invalidValue") });
    }
  });
}

/** Reads the file as UTF-8 or UTF-16, and otherwise as the older encodings Japanese and Western banks still export. */
export function decodeStatement(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { /* An older encoding. */ }
  try {
    const japanese = new TextDecoder("shift_jis", { fatal: true }).decode(bytes);
    // Accented Western text can also decode without errors, but not into these words.
    if (/日付|取引日|年月日|取扱日|入金|出金|金額/.test(japanese)) return japanese;
  } catch { /* Not Japanese. */ }
  return new TextDecoder("windows-1252").decode(bytes);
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

export function readBankStatement(source: string, decimals: number, symbol: string, format?: DateFormat): StatementEntry[] {
  const rows = /<OFX\b/i.test(source) ? readOfx(source, decimals) : readCsv(source.replace(/^\uFEFF/, ""), decimals, symbol, format);
  if (!rows.length || rows.length > 2500) throw userError("errors.statement.count");
  return rows;
}
