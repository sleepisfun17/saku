"use client";

import { useEffect, useState } from "react";

/** Short, so the answer is there before the typed transaction is saved. */
const pause = 100;

/** Asks the server about what is being typed. Returns null until the answer for this exact address is in, or when it is empty. */
export function useLookup<T>(url: string): T | null {
  const [found, setFound] = useState<{ url: string; data: T } | null>(null);
  useEffect(() => {
    if (!url) return;
    const request = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(url, { cache: "no-store", signal: request.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error(`${url.split("?")[0]}: ${response.status}`);
          setFound({ url, data: (await response.json()) as T });
        })
        // Only a hint, so a failed check doesn't get in the way of saving the transaction.
        .catch((error) => { if (!request.signal.aborted) console.error(error); });
    }, pause);
    return () => { window.clearTimeout(timer); request.abort(); };
  }, [url]);
  return found?.url === url ? found.data : null;
}
