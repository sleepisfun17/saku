"use client";

import type { Shortfall } from "@/db/shortfall";
import { formatMoney } from "@/domain/money";
import { useLocale } from "@/i18n/client";
import type { Entry, LedgerData } from "./ledger/types";
import { useLookup } from "./use-lookup";

/** What a payment will take from the account's backup. `amount` is signed; leave it null when nothing is being paid. */
export function useShortfall({ accounts, accountId, date, amount, entry }: {
  accounts: LedgerData["accounts"]; accountId: string; date: string; amount: number | null; entry?: Entry;
}) {
  const account = accounts.find(({ id }) => id === accountId);
  // Saving an entry with the same money leaves its transfer alone.
  const unchanged = entry && entry.accountId === accountId && entry.date === date && entry.amount === amount;
  const asks = account?.backupAccountId && date && amount && amount < 0 && !unchanged;
  const query = asks ? `/api/shortfall?${new URLSearchParams({ account: accountId, date, amount: String(amount), id: entry?.id ?? "" })}` : "";
  const shortfall = useLookup<{ shortfall: Shortfall | null }>(query)?.shortfall;
  return account && shortfall ? { ...shortfall, accountName: account.name } : null;
}

export function ShortfallNote({ shortfall, symbol, decimals }: { shortfall: ReturnType<typeof useShortfall>; symbol: string; decimals: number }) {
  const { t } = useLocale();
  if (!shortfall) return null;
  const { own, rest, enough, backup, accountName } = shortfall;
  const text = !enough ? t.ledger.shortfallTooLow : own ? t.ledger.shortfallShared : t.ledger.shortfallAll;
  const values: Record<string, string> = { account: accountName, backup: backup.name };
  const amounts: Record<string, number> = { own, rest, balance: backup.balance };
  return (
    <p className={`shortfall-note ${enough ? "" : "too-low"}`} role="status">
      {text.split(/\{(\w+)\}/).map((part, index) => index % 2 === 0 ? part
        : part in amounts ? <b className="number" key={index}>{formatMoney(amounts[part]!, symbol, decimals)}</b> : values[part])}
    </p>
  );
}
