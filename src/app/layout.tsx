import type { Metadata, Viewport } from "next";
import { budgetDatabase, readSettings } from "@/db";
import { accountPickerGroups, sidebarAccountLayout } from "@/db/accountSidebar";
import { ledgerAccounts, ledgerPayeesAndCategories } from "@/db/ledger";
import { localDate } from "@/domain/cycleEngine";
import { getMessages } from "@/i18n";
import { LocaleProvider } from "@/i18n/client";
import { getServerLocale } from "@/i18n/server";
import { Sidebar } from "@/components/shell";
import { PageProgress } from "@/components/page-progress";
import { MotionProvider } from "@/components/motion";
import { initializeTheme } from "@/components/theme-preference";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Saku · Personal budget", template: "%s · Saku" },
  description: "Envelope budgeting around your payday, with an account ledger and personal loan tracking.",
  manifest: "/manifest.json",
  icons: { icon: "/icons/saku-192.png", apple: "/icons/saku-apple-180.png" },
  appleWebApp: { capable: true, title: "Saku", statusBarStyle: "default" },
};
export const viewport: Viewport = { themeColor: [
  { media: "(prefers-color-scheme: light)", color: "#132238" },
  { media: "(prefers-color-scheme: dark)", color: "#0a0f16" },
], viewportFit: "cover", interactiveWidget: "resizes-content" };
export const dynamic = "force-dynamic";

export default async function RootLayout({ children, modal }: Readonly<{ children: React.ReactNode; modal: React.ReactNode }>) {
  const locale = await getServerLocale();
  const t = getMessages(locale);
  const database = budgetDatabase();
  const { currencySymbol, currencyDecimals, timeZone, dateFormat } = readSettings(database);
  const accounts = ledgerAccounts(database);
  const accountGroups = accountPickerGroups(database, { accountList: accounts, includeClosed: false });
  const { payees, categories, categoryGroups, payeeRules } = ledgerPayeesAndCategories(database);
  const today = localDate(timeZone);
  return <html lang={locale} suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: initializeTheme }} /></head><body>
    <LocaleProvider initialLocale={locale} dateFormat={dateFormat}>
      <MotionProvider>
        <a className="skip-link" href="#main-content">{t.nav.skipToContent}</a>
        <PageProgress />
        <div className="app-shell">
          <Sidebar
            accountLayout={sidebarAccountLayout(database, accounts)}
            symbol={currencySymbol}
            decimals={currencyDecimals}
            quickAdd={{ accounts, accountGroups, payees, categories, categoryGroups, payeeRules, today }}
          />
          <main className="workspace" id="main-content">{children}</main>
          {modal}
        </div>
      </MotionProvider>
    </LocaleProvider>
  </body></html>;
}
