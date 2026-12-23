"use client";

import { getMessages } from "@/i18n";
import "./globals.css";

// Replaces the whole page when the layout itself fails, for example if the database can't be opened.
// The saved language isn't available at that point, so both are shown.
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  const messages = [getMessages("en").common, getMessages("id").common];
  return <html lang="en"><body>
    <title>Saku</title>
    <main className="global-error" role="alert">
      {messages.map((t, index) => <div key={t.loadFailedTitle} lang={index ? "id" : "en"}><h1>{t.loadFailedTitle}</h1><p>{t.loadFailedHint}</p></div>)}
      <button type="button" className="button primary" onClick={() => retry()}>{messages.map(({ tryAgain }) => tryAgain).join(" · ")}</button>
    </main>
  </body></html>;
}
