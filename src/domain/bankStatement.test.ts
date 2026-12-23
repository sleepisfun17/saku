import { describe, expect, it } from "vitest";
import { decodeStatement, readBankStatement } from "./bankStatement";

const read = (lines: string[], { decimals = 2, symbol = "$", format }: { decimals?: number; symbol?: string; format?: Parameters<typeof readBankStatement>[3] } = {}) =>
  readBankStatement(lines.join("\n"), decimals, symbol, format);
const dates = (values: string[], format?: Parameters<typeof readBankStatement>[3], symbol = "$") =>
  read(["Date;Amount", ...values.map((value) => `${value};1`)], { format, symbol }).map(({ date }) => date);
const amounts = (values: string[]) => read(["Date;Amount", ...values.map((value) => `2026-11-24;${value}`)]).map(({ amount }) => amount);

describe("statement layouts", () => {
  it("finds the header below account details and ignores closing lines", () => {
    expect(read(["Account:;12345", "Period;1 to 30 November", "", "Booking date;Description;Amount (EUR)", "24.11.2026;Coffee;-3,50", "Total rows: 1;;"]))
      .toEqual([{ date: "2026-11-24", amount: -350, payee: "Coffee", memo: "", sourceId: undefined }]);
  });

  it("reads tabs and quoted delimiters", () => {
    expect(read(["Date\tAmount\tPayee", '2026-11-24\t5\t"A\tB"'])).toMatchObject([{ amount: 500, payee: "A\tB" }]);
    expect(read(["Date,Amount,Payee", '2026-11-24,5,"A; B"'])).toMatchObject([{ payee: "A; B" }]);
  });

  it("reads Indonesian and Japanese exports", () => {
    expect(read(["Tanggal,Keterangan,Jumlah,DB/CR", '05/12/2026,Belanja,"50.000,00",DB', '06/12/2026,Gaji,"1.000.000,00",CR'], { decimals: 0, symbol: "Rp" }))
      .toMatchObject([{ date: "2026-12-05", amount: -50_000, payee: "Belanja" }, { date: "2026-12-06", amount: 1_000_000 }]);
    expect(read(["お取引日,摘要,お支払金額(円),お預り金額(円)", '2026/12/1,カード,"1,200",', '2026年12月2日,給料,,"300,000"'], { decimals: 0, symbol: "¥" }))
      .toMatchObject([{ date: "2026-12-01", amount: -1200, payee: "カード" }, { date: "2026-12-02", amount: 300_000, payee: "給料" }]);
  });

  it("refuses unsigned card charges, missing headers, and rows with an amount but no date", () => {
    expect(() => read(["利用日,利用店名,利用金額", "2026/12/01,Shop,1200"])).toThrow(/Date header/);
    expect(() => read(["When,What", "2026-12-01,5"])).toThrow(/Date header/);
    expect(() => read(["Note", "Date,Amount", "Pending,-5"])).toThrow(/record 3/);
    expect(() => read(["Date,Amount", "2026-12-01,"])).toThrow(/record 2/);
  });
});

describe("statement dates", () => {
  it("reads unambiguous formats", () => {
    expect(dates(["2026/11/4", "20261104", "4.11.2026", "2026-11-04 10:30", "2026-11-04T10:30:00Z", "4 Nov 2026", "04-Nov-2026", "Nov 4, 2026"]))
      .toEqual(Array(8).fill("2026-11-04"));
    expect(dates(["17 Agustus 2026", "1 Mei 2026", "25 Des 2026"])).toEqual(["2026-08-17", "2026-05-01", "2026-12-25"]);
  });

  it("lets one clear date decide the order for the whole file", () => {
    expect(dates(["05/12/2026", "24/12/2026"], "MM/dd/yyyy")).toEqual(["2026-12-05", "2026-12-24"]);
    expect(dates(["05/12/2026", "05/24/2026"], "dd/MM/yyyy")).toEqual(["2026-05-12", "2026-05-24"]);
  });

  it("uses the setting or the rupiah convention when no date is clear, and otherwise refuses", () => {
    expect(dates(["05/12/2026"], "dd/MM/yyyy")).toEqual(["2026-12-05"]);
    expect(dates(["05/12/2026"], "MM/dd/yyyy")).toEqual(["2026-05-12"]);
    expect(dates(["05/12/2026"], "yyyy/MM/dd", "Rp")).toEqual(["2026-12-05"]);
    expect(() => dates(["05/12/2026"], "yyyy/MM/dd")).toThrow(/day\/month or month\/day/);
    expect(() => dates(["24/12/2026", "12/24/2026"], "dd/MM/yyyy")).toThrow();
    expect(() => dates(["31/02/2026"])).toThrow();
    expect(() => dates(["05/12/26"])).toThrow();
  });
});

describe("statement amount styles", () => {
  it("reads signs, currency markers, and European decimals", () => {
    expect(amounts(["$1,234.50", "-$5", "$-5", "($5.00)", "5.00-", "5.00 DB", "5.00 CR", "USD 5", "5 EUR", "\u22125", "1.234,50", "12,50", "1 234,50", "1,234"]))
      .toEqual([123_450, -500, -500, -500, -500, -500, 500, 500, 500, -500, 123_450, 1250, 123_450, 123_400]);
  });
  it("still refuses what it can't read", () => {
    for (const value of ["1.234", "5.005", "abc", "1.2.3", "5-5"]) expect(() => amounts([value]), value).toThrow();
  });
});

describe("statement encodings", () => {
  it("reads UTF-8, UTF-16, Shift JIS, and Western files", () => {
    const text = "Date,Amount,Payee\n2026-12-01,5,日本";
    expect(decodeStatement(new TextEncoder().encode(text))).toBe(text);
    expect(decodeStatement(new Uint8Array([0xff, 0xfe, ...Buffer.from(text, "utf16le")]))).toBe(text);
    // 日付,入金 in Shift JIS
    expect(decodeStatement(new Uint8Array([0x93, 0xfa, 0x95, 0x74, 0x2c, 0x93, 0xfc, 0x8b, 0xe0]))).toBe("日付,入金");
    expect(decodeStatement(new Uint8Array([...Buffer.from("Date,Amount,Payee\n2026-12-01,5,Café Noir", "latin1")]))).toContain("Café Noir");
  });
});
