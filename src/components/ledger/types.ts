import type { ledgerWorkspace } from "@/db/ledger";

export type LedgerData = ReturnType<typeof ledgerWorkspace>;
export type Entry = LedgerData["entries"][number];
export type LedgerRow = Entry & { accountName: string; payeeName: string; categoryName: string; splitNames: string[] };
