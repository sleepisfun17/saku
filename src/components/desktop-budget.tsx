"use client";

import { useEffect, useState } from "react";
import { fill } from "@/i18n";
import { useLocale } from "@/i18n/client";
import type { AppUpdates } from "./use-app-updates";

declare global {
  interface Window {
    /** Set by the Windows app (desktop/preload.cjs). */
    sakuDesktop?: {
      server: () => Promise<string | null>;
      change: () => Promise<void>;
      /** Missing in versions before 0.15.0. */
      updates?: AppUpdates;
    };
  }
}

/** Where the Windows app keeps the budget it shows. A browser has nothing to choose. */
export function DesktopBudget() {
  const { t } = useLocale();
  const [place, setPlace] = useState<{ server: string | null } | null>(null);
  useEffect(() => {
    window.sakuDesktop?.server().then((server) => setPlace({ server }), console.error);
  }, []);
  if (!place) return null;
  return (
    <section className="panel" aria-labelledby="desktop-budget">
      <header className="panel-header">
        <div>
          <h2 id="desktop-budget">{t.settings.desktopTitle}</h2>
          <p>{place.server ? fill(t.settings.desktopServer, { address: place.server }) : t.settings.desktopHere}</p>
        </div>
        <button className="button secondary" type="button" onClick={() => void window.sakuDesktop?.change()}>{t.settings.desktopChange}</button>
      </header>
    </section>
  );
}
