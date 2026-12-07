import Link from "next/link";
import { budgetDatabase } from "@/db";
import { accountPickerGroups } from "@/db/accountSidebar";
import { EmptyState, PageHeader } from "@/components/page";
import { StatementImport } from "@/components/statement-import";
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";

export async function generateMetadata() {
  const locale = await getServerLocale();
  return { title: getMessages(locale).imports.statementTitle };
}

export default async function StatementImportPage({ searchParams }: { searchParams: Promise<{ account?: string }> }) {
  const locale = await getServerLocale();
  const t = getMessages(locale);
  const { account } = await searchParams;
  const accountGroups = accountPickerGroups(budgetDatabase());
  const initial = accountGroups.some(({ accounts }) => accounts.some(({ id }) => id === account)) ? account : undefined;
  return <>
    <PageHeader title={t.imports.statementTitle} description={t.imports.statementDesc}
      actions={<Link className="button secondary" href={initial ? `/ledger?account=${encodeURIComponent(initial)}` : "/ledger"}>
        {locale === "id" ? "Kembali ke transaksi" : "Back to transactions"}
      </Link>} />
    {accountGroups.length ? <StatementImport accountGroups={accountGroups} initial={initial} /> : <EmptyState title={t.forecast.emptyAccounts} />}
  </>;
}
