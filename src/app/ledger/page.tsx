import { budgetDatabase, readSettings } from "@/db";
import { ledgerWorkspace } from "@/db/ledger";
import { accountPickerGroups } from "@/db/accountSidebar";
import { lastReconciledDates } from "@/db/reconciliation";
import { localDate } from "@/domain/cycleEngine";
import { Ledger } from "@/components/ledger";
import { PageHeader } from "@/components/page";
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";

export async function generateMetadata() {
  const locale = await getServerLocale();
  return { title: getMessages(locale).ledger.title };
}

export default async function LedgerPage({ searchParams }: { searchParams: Promise<{ account?: string }> }) {
  const locale = await getServerLocale();
  const t = getMessages(locale);
  const { account } = await searchParams;
  const database = budgetDatabase();
  const { currencySymbol, currencyDecimals, timeZone } = readSettings(database);
  const data = ledgerWorkspace(database);
  const selected = data.accounts.find(({ id }) => id === account)?.id;
  return <>
    <PageHeader title={t.ledger.title} description={t.ledger.description} />
    <Ledger key={selected ?? "all"} initialAccount={selected} data={data}
      accountGroups={accountPickerGroups(database, { accountList: data.accounts, includeClosed: true })} reconciledDates={lastReconciledDates(database)}
      today={localDate(timeZone)} symbol={currencySymbol} decimals={currencyDecimals} />
  </>;
}
