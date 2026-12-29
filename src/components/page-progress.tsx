"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useLocale } from "@/i18n/client";

const NAVIGATE = "saku:navigate";

/** Call just before `router.push` or `router.replace`; clicked links are noticed on their own. */
export function showPageProgress(href: string) {
  window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: href }));
}

/**
 * A thin bar for pages that are slow to open, while the current page stays usable. This replaces `loading.tsx`:
 * React keeps such a screen up for about 0.3 s once shown, which would slow down pages that open in 0.05 s.
 */
export function PageProgress() {
  // The address changes when the new page is on screen, so a new key ends the bar.
  return <ProgressBar key={`${usePathname()}?${useSearchParams()}`} />;
}

function ProgressBar() {
  const { t } = useLocale();
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const stop = () => setLoading(false);
    const start = (href: string) => {
      const next = new URL(href, window.location.href);
      const { origin, pathname, search } = window.location;
      // Choosing the current page again also cancels a page that is still loading.
      if (next.origin !== origin || (next.pathname === pathname && next.search === search)) return stop();
      setLoading(true);
    };
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      // Next.js prevents the browser's own navigation for the links it handles, and leaves new tabs and downloads alone.
      if (link && event.defaultPrevented) start(link.href);
    };
    const onNavigate = (event: Event) => start((event as CustomEvent<string>).detail);
    window.addEventListener("click", onClick);
    window.addEventListener("popstate", stop);
    window.addEventListener(NAVIGATE, onNavigate);
    return () => {
      window.removeEventListener("click", onClick);
      window.removeEventListener("popstate", stop);
      window.removeEventListener(NAVIGATE, onNavigate);
    };
  }, []);

  // Its stylesheet keeps it invisible for the first 0.2 s, so everyday clicks don't flicker. A timer here would be late:
  // on a slow computer, building the new page can keep scripts busy the whole time.
  return loading ? <div className="page-progress" role="progressbar" aria-label={t.common.loadingPage} /> : null;
}
