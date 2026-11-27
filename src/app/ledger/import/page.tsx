import Link from "next/link";
import { eq } from "drizzle-orm";
import { budgetDatabase } from "@/db";
import { accounts } from "@/db/schema";
import { EmptyState, PageHeader } from "@/components/page";
import { StatementImport } from "@/components/statement-import";

export const metadata = { title: "Import bank statement" };

export default async function StatementImportPage({ searchParams }: { searchParams: Promise<{ account?: string }> }) {
  const { account } = await searchParams;
  const list = budgetDatabase().db.select({ id: accounts.id, name: accounts.name }).from(accounts)
    .where(eq(accounts.closed, false)).orderBy(accounts.sortOrder, accounts.name).all();
  const initial = list.find(({ id }) => id === account)?.id;
  return <>
    <PageHeader title="Import bank statement" description="Match transactions from your bank or add new entries."
      actions={<Link className="button secondary" href={initial ? `/ledger?account=${encodeURIComponent(initial)}` : "/ledger"}>Back to transactions</Link>} />
    {list.length ? <StatementImport accounts={list} initial={initial} /> : <EmptyState title="Add an open account before importing" />}
  </>;
}
