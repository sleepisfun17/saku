"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useState, type ReactNode } from "react";
import { formatDate, formatMonth, type DateFormat } from "@/domain/dateFormat";
import { getMessages, localeCookieKey, type Locale, type Messages } from ".";

type LocaleContextValue = {
  locale: Locale;
  t: Messages;
  dateFormat: DateFormat;
  /** Formats an ISO date in the configured display format. */
  formatDate: (iso: string, withYear?: boolean) => string;
  formatMonth: (nominalMonth: string) => string;
  setLocale: (next: Locale) => void;
};

const LocaleContext = createContext<LocaleContextValue>({
  locale: "en",
  t: getMessages("en"),
  dateFormat: "yyyy/MM/dd",
  formatDate: (iso, withYear = true) => formatDate(iso, "yyyy/MM/dd", { withYear }),
  formatMonth: (month) => formatMonth(month, "yyyy/MM/dd"),
  setLocale: () => {},
});

export function LocaleProvider({ initialLocale, dateFormat = "yyyy/MM/dd", children }: { initialLocale: Locale; dateFormat?: DateFormat; children: ReactNode }) {
  const router = useRouter();
  const [locale, setLocaleState] = useState<Locale>(initialLocale);

  const setLocale = (next: Locale) => {
    if (next === locale) return;
    document.cookie = `${localeCookieKey}=${next}; path=/; max-age=31536000; SameSite=Lax`;
    document.documentElement.lang = next;
    setLocaleState(next);
    router.refresh();
  };

  return (
    <LocaleContext.Provider value={{
      locale, t: getMessages(locale), dateFormat, setLocale,
      formatDate: (iso, withYear = true) => formatDate(iso, dateFormat, { withYear, locale }),
      formatMonth: (month) => formatMonth(month, dateFormat, locale),
    }}>
      {children}
    </LocaleContext.Provider>
  );
}

export function useLocale() {
  return useContext(LocaleContext);
}
