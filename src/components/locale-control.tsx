"use client";

import { useLocale } from "@/i18n/client";

export function LocaleControl() {
  const { locale, t, setLocale } = useLocale();
  const next = locale === "en" ? "id" : "en";
  return (
    <button
      type="button"
      className="locale-control"
      title={t.nav.switchLanguage}
      aria-label={t.nav.switchLanguage}
      onClick={() => setLocale(next)}
    >
      {locale.toUpperCase()}
    </button>
  );
}
