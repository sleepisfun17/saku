import { budgetDatabase, readSettings } from "@/db";
import { ledgerWorkspace } from "@/db/ledger";
import { accountPickerGroups } from "@/db/accountSidebar";
import { lastReconciledDates } from "@/db/reconciliation";
import { localDate } from "@/domain/cycleEngine";
import { Ledger } from "@/components/ledger";
import { PageHeader } from "@/components/page";

export const metadata = { title: "Transactions" };

export default async function LedgerPage({ searchParams }: { searchParams: Promise<{ account?: string }> }) {
  const { account } = await searchParams;
  const database = budgetDatabase();
  const { currencySymbol, currencyDecimals, timeZone } = readSettings(database);
  const data = ledgerWorkspace(database);
  const selected = data.accounts.find(({ id }) => id === account)?.id;
  return <>
    <PageHeader title="Transactions" description="Record purchases, transfer money, and reconcile your accounts." />
    <Ledger key={selected ?? "all"} initialAccount={selected} data={data}
      accountGroups={accountPickerGroups(database, { accountList: data.accounts, includeClosed: true })} reconciledDates={lastReconciledDates(database)}
      today={localDate(timeZone)} symbol={currencySymbol} decimals={currencyDecimals} />
  </>;
}
