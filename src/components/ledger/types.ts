import type { LedgerPage } from "@/db/ledgerPage";

/** `entries` holds the transactions on this page with their split parts and the other side of each transfer. */
export type LedgerData = Pick<LedgerPage, "accounts" | "payees" | "categories" | "categoryGroups" | "payeeRules" | "entries">;
export type Entry = LedgerData["entries"][number];
export type LedgerRow = Entry & { accountName: string; payeeName: string; categoryName: string; splitNames: string[] };
