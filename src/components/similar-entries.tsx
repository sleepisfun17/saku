"use client";

import { useEffect, useState } from "react";
import type { SimilarEntry } from "@/db/similarEntries";
import { useLocale } from "@/i18n/client";

/** Short, so the note is there before the typed transaction is saved. */
const pause = 100;

/** Looks up what a new transaction may repeat. `amount` is signed; leave it null when there is nothing to check. */
export function useSimilarEntries({ accountId, date, amount }: { accountId: string; date: string; amount: number | null }) {
  const query = amount && accountId && date ? `${new URLSearchParams({ account: accountId, date, amount: String(amount) })}` : "";
  const [found, setFound] = useState<{ query: string; entries: SimilarEntry[] }>({ query: "", entries: [] });
  useEffect(() => {
    if (!query) return;
    const request = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(`/api/similar?${query}`, { cache: "no-store", signal: request.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error(`Similar entries: ${response.status}`);
          const { entries } = (await response.json()) as { entries: SimilarEntry[] };
          setFound({ query, entries });
        })
        // Only a hint, so a failed check doesn't get in the way of adding the transaction.
        .catch((error) => { if (!request.signal.aborted) console.error(error); });
    }, pause);
    return () => { window.clearTimeout(timer); request.abort(); };
  }, [query]);
  return found.query === query ? found.entries : [];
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
