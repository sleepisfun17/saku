"use client";

import type { SimilarEntry } from "@/db/similarEntries";
import { useLocale } from "@/i18n/client";
import { useLookup } from "./use-lookup";

const none: SimilarEntry[] = [];

/** Looks up what a new transaction may repeat. `amount` is signed; leave it null when there is nothing to check. */
export function useSimilarEntries({ accountId, date, amount }: { accountId: string; date: string; amount: number | null }) {
  const query = amount && accountId && date ? `${new URLSearchParams({ account: accountId, date, amount: String(amount) })}` : "";
  return useLookup<{ entries: SimilarEntry[] }>(query && `/api/similar?${query}`)?.entries ?? none;
}

/** Doesn't stop anyone from saving: two equal purchases can both be real. */
export function SimilarEntriesNote({ entries }: { entries: SimilarEntry[] }) {
  const { t, formatDate } = useLocale();
  if (!entries.length) return null;
  return (
    <div className="similar-entries" role="status">
      <strong>{t.ledger.similar}</strong>
      <ul>
        {entries.map(({ id, date, payee, notes, categories }) => (
          <li key={id}>{[formatDate(date), payee, notes, categories.join(", ")].filter(Boolean).join(" · ")}</li>
        ))}
      </ul>
    </div>
  );
}
