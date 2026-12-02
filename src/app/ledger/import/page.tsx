import Link from "next/link";
import { budgetDatabase } from "@/db";
import { accountPickerGroups } from "@/db/accountSidebar";
import { EmptyState, PageHeader } from "@/components/page";
import { StatementImport } from "@/components/statement-import";

export const metadata = { title: "Import bank statement" };

export default async function StatementImportPage({ searchParams }: { searchParams: Promise<{ account?: string }> }) {
  const { account } = await searchParams;
  const accountGroups = accountPickerGroups(budgetDatabase());
  const initial = accountGroups.some(({ accounts }) => accounts.some(({ id }) => id === account)) ? account : undefined;
  return <>
    <PageHeader title="Import bank statement" description="Match transactions from your bank or add new entries."
      actions={<Link className="button secondary" href={initial ? `/ledger?account=${encodeURIComponent(initial)}` : "/ledger"}>Back to transactions</Link>} />
    {accountGroups.length ? <StatementImport accountGroups={accountGroups} initial={initial} /> : <EmptyState title="Add an open account before importing" />}
  </>;
}
