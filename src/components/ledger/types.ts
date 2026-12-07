import type { ledgerWorkspace } from "@/db/ledger";

export type LedgerData = ReturnType<typeof ledgerWorkspace>;
export type Entry = LedgerData["entries"][number];
export type LedgerRow = Entry & { accountName: string; payeeName: string; categoryName: string };
export type SplitDraft = { id: number; categoryId: string; payment: string; deposit: string; notes: string };
