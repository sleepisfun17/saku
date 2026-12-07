import type { Metadata, Viewport } from "next";
import { budgetDatabase, readSettings } from "@/db";
import { accountPickerGroups, sidebarAccountLayout } from "@/db/accountSidebar";
import { ledgerAccounts, ledgerPayeesAndCategories } from "@/db/ledger";
import { localDate } from "@/domain/cycleEngine";
import { Sidebar } from "@/components/shell";
import { initializeTheme } from "@/components/theme-preference";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Saku · Personal budget", template: "%s · Saku" },
  description: "Envelope budgeting around your payday, with an account ledger and personal loan tracking.",
  manifest: "/manifest.json",
  icons: { icon: "/icons/saku-192.png", apple: "/icons/saku-192.png" },
  appleWebApp: { capable: true, title: "Saku", statusBarStyle: "default" },
};
export const viewport: Viewport = { themeColor: "#171727" };
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const database = budgetDatabase();
  const { currencySymbol, currencyDecimals, timeZone } = readSettings(database);
  const accounts = ledgerAccounts(database);
  const accountGroups = accountPickerGroups(database, { accountList: accounts, includeClosed: false });
  const { payees, categories, categoryGroups, payeeRules } = ledgerPayeesAndCategories(database);
  const today = localDate(timeZone);
  return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: initializeTheme }} /></head><body><div className="app-shell">
    <Sidebar
      accountLayout={sidebarAccountLayout(database, accounts)}
      symbol={currencySymbol}
      decimals={currencyDecimals}
      quickAdd={{ accounts, accountGroups, payees, categories, categoryGroups, payeeRules, today }}
    />
    <main className="workspace" id="main-content">{children}</main>
  </div></body></html>;
}
