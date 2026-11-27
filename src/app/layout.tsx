import type { Metadata, Viewport } from "next";
import { budgetDatabase, readSettings } from "@/db";
import { sidebarAccountLayout } from "@/db/accountSidebar";
import { ledgerWorkspace } from "@/db/ledger";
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
  const { currencySymbol, currencyDecimals } = readSettings(database);
  const { accounts } = ledgerWorkspace(database);
  return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: initializeTheme }} /></head><body><div className="app-shell">
    <Sidebar accountLayout={sidebarAccountLayout(database, accounts)} symbol={currencySymbol} decimals={currencyDecimals} />
    <main className="workspace" id="main-content">{children}</main>
  </div></body></html>;
}
