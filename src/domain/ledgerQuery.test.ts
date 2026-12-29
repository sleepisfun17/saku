import { expect, it } from "vitest";
import { defaultLedgerQuery, ledgerHref, readLedgerQuery, type LedgerQuery } from "./ledgerQuery";

const read = (href: string) => readLedgerQuery(Object.fromEntries(new URL(href, "http://saku").searchParams));

it("keeps every choice in the address, and leaves out the usual ones", () => {
  const query: LedgerQuery = { account: "a b", search: "café & co", status: "cleared", category: "food", payee: "7-eleven", sort: "payment", descending: false, page: 3 };
  expect(read(ledgerHref(query))).toEqual(query);
  expect(ledgerHref(defaultLedgerQuery)).toBe("/ledger");
  expect(read("/ledger")).toEqual(defaultLedgerQuery);
});

it("ignores values it doesn't know", () => {
  expect(readLedgerQuery({ status: "gone", sort: "id; drop table", page: "-2", q: ["a", "b"] })).toEqual(defaultLedgerQuery);
  for (const page of ["0", "1.5", "x", "1e99"]) expect(readLedgerQuery({ page }).page).toBe(1);
});
