import { budgetDatabase, readSettings } from "@/db";
import { ledgerPage } from "@/db/ledgerPage";
import { accountPickerGroups } from "@/db/accountSidebar";
import { lastReconciledDates } from "@/db/reconciliation";
import { localDate } from "@/domain/cycleEngine";
import { readLedgerQuery } from "@/domain/ledgerQuery";
import { Ledger } from "@/components/ledger";
import { PageHeader } from "@/components/page";
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";

export async function generateMetadata() {
  const locale = await getServerLocale();
  return { title: getMessages(locale).ledger.title };
}

export default async function LedgerPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const locale = await getServerLocale();
  const t = getMessages(locale);
  const query = readLedgerQuery(await searchParams);
  const database = budgetDatabase();
  const { currencySymbol, currencyDecimals, timeZone } = readSettings(database);
  const today = localDate(timeZone);
  const data = ledgerPage(database, query, { today, t });
  const account = data.accounts.some(({ id }) => id === query.account) ? query.account : "";
  return <>
    <PageHeader title={t.ledger.title} description={t.ledger.description} />
    <Ledger data={data} query={{ ...query, account, page: data.page }}
      accountGroups={accountPickerGroups(database, { accountList: data.accounts, includeClosed: true })} reconciledDates={lastReconciledDates(database)}
      today={today} symbol={currencySymbol} decimals={currencyDecimals} />
  </>;
}
