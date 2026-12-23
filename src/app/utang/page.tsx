import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Scale } from "lucide-react";
import { budgetDatabase, readSettings } from "@/db";
import { accountUtangLoans } from "@/db/accountUtang";
import { accountPickerGroups } from "@/db/accountSidebar";
import { accounts, contacts, transactions, utangPayments, utangRecords } from "@/db/schema";
import { localDate } from "@/domain/cycleEngine";
import { formatMoney } from "@/domain/money";
import { summarizeUtang } from "@/domain/utangEngine";
import { dayLabel, EmptyState, PageHeader } from "@/components/page";
import { RollingMoney } from "@/components/motion";
import { AnimatedDetails, StaggeredPanel } from "@/components/animated-details";
import { EditLoan, EditRepayment, NewLoan, Repayment } from "@/components/utang-controls";
import { getMessages } from "@/i18n";
import { getServerLocale } from "@/i18n/server";

export async function generateMetadata() {
  const locale = await getServerLocale();
  return { title: getMessages(locale).loans.title };
}

export default async function UtangPage() {
  const locale = await getServerLocale();
  const t = getMessages(locale);
  const database = budgetDatabase();
  const { db } = database;
  const { currencySymbol, currencyDecimals: decimals, timeZone, dateFormat } = readSettings(database);
  const today = localDate(timeZone);
  const tracked = accountUtangLoans(database);
  const trackedIds = new Set(tracked.map(({ accountId }) => accountId));
  const accountGroups = accountPickerGroups(database)
    .map((group) => ({ ...group, accounts: group.accounts.filter(({ id }) => !trackedIds.has(id)) }))
    .filter(({ accounts }) => accounts.length > 0);
  const people = db.select().from(contacts).orderBy(contacts.name).all();
  const payments = db.select().from(utangPayments).orderBy(utangPayments.date).all().reverse();
  const cashAccounts = new Map(db.select({ id: transactions.id, accountId: transactions.accountId }).from(transactions).all().map(({ id, accountId }) => [id, accountId]));
  const accountNames = new Map(db.select({ id: accounts.id, name: accounts.name }).from(accounts).all().map(({ id, name }) => [id, name]));
  const cashAccount = (transactionId: string | null) => {
    const accountId = transactionId ? cashAccounts.get(transactionId) : undefined;
    return { accountId, accountName: accountId && accountNames.get(accountId) };
  };
  const manual = db.select().from(utangRecords).all().map((loan) => ({
    ...loan, account: null, cashAccountId: loan.transactionId ? cashAccounts.get(loan.transactionId) : undefined,
    history: payments.filter(({ recordId }) => recordId === loan.id),
  }));
  const loans = [...manual, ...tracked.map((loan) => ({ ...loan, id: loan.accountId, title: loan.account.name,
    createdDate: loan.firstAdvance, notes: "", cashAccountId: undefined, history: loan.payments.toReversed(),
  }))].sort((left, right) => (right.createdDate ?? "").localeCompare(left.createdDate ?? ""));
  const { owedToMe, iOwe, netPosition } = summarizeUtang(loans);
  const money = (amount: number) => formatMoney(amount, currencySymbol, decimals);

  const statusLabel = (status: "open" | "partial" | "settled") =>
    status === "settled" ? t.loans.settled : status === "partial" ? t.loans.partial : t.loans.open;

  return <>
    <PageHeader title={t.loans.title} description={t.loans.description} actions={<NewLoan today={today} accountGroups={accountGroups} contacts={people} />} />
    <section className="metrics" aria-label={t.loans.title}>
      <article className="metric"><div className="metric-icon mint"><ArrowDownLeft size={21} /></div><p>{t.loans.owedToMe}</p><strong><RollingMoney amount={owedToMe} symbol={currencySymbol} decimals={decimals} /></strong></article>
      <article className="metric"><div className="metric-icon peach"><ArrowUpRight size={21} /></div><p>{t.loans.iOwe}</p><strong><RollingMoney amount={iOwe} symbol={currencySymbol} decimals={decimals} /></strong></article>
      <article className="metric hero-metric"><div className="metric-icon"><Scale size={20} /></div><p>{t.loans.netPosition}</p><strong><RollingMoney amount={netPosition} symbol={currencySymbol} decimals={decimals} /></strong></article>
    </section>
    {!loans.length ? <section className="panel"><EmptyState title={t.loans.emptyTitle}>{t.loans.emptyHint}</EmptyState></section> : <div className="loans-list">
      {people.map((person, index) => {
        const records = loans.filter(({ contactId }) => contactId === person.id);
        if (!records.length) return null;
        const summary = summarizeUtang(records);
        return <StaggeredPanel key={person.id} index={index}>
          <header className="panel-header person-header"><div className="person"><div className="avatar">{person.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("")}</div>
            <div><h2>{person.name}</h2><p>{money(summary.owedToMe)} {t.loans.owedToMe.toLowerCase()} · {money(summary.iOwe)} {t.loans.iOwe.toLowerCase()}</p></div></div></header>
          {records.map((loan) => {
            const { history } = loan;
            const direction = loan.direction === "lent"
              ? (locale === "id" ? "Dipinjamkan" : "Lent")
              : (locale === "id" ? "Meminjam" : "Borrowed");
            const controls = { id: loan.id, title: loan.title, today, accountGroups, accountId: loan.cashAccountId,
              remaining: loan.remainingAmount, symbol: currencySymbol, decimals, trackedAccount: Boolean(loan.account) };
            const canRepay = loan.status !== "settled" && (!loan.account || (!loan.account.closed && accountGroups.length > 0));
            return <article className="loan-row" key={loan.account ? `account:${loan.id}` : loan.id}>
              <div className="loan-info"><div><h3>{loan.title}</h3><span className={`pill status ${loan.status}`}>{statusLabel(loan.status)}</span></div>
                <p>{loan.account ? <>{direction} · <Link className="text-link" href={`/ledger?account=${encodeURIComponent(loan.account.id)}`}>{locale === "id" ? "Akun tertaut" : "Linked account"}</Link></>
                  : `${direction} ${money(loan.principalAmount)} · ${dayLabel(loan.createdDate, true, locale, dateFormat)}`}{loan.dueDate ? ` · ${t.loans.due} ${dayLabel(loan.dueDate, true, locale, dateFormat)}` : ""}</p>
                {loan.notes && <p>{loan.notes}</p>}</div>
              <div className="loan-balance"><strong><RollingMoney amount={loan.remainingAmount} symbol={currencySymbol} decimals={decimals} /></strong><span>{t.ledger.remaining}</span></div>
              {(canRepay || !loan.account) && <div className="loan-actions">
                {canRepay && <><Repayment {...controls} /><Repayment {...controls} settle /></>}
                {!loan.account && <EditLoan loan={{ id: loan.id, title: loan.title, contactId: loan.contactId, direction: loan.direction,
                  principalAmount: loan.principalAmount, createdDate: loan.createdDate, dueDate: loan.dueDate, notes: loan.notes,
                  hasPayments: history.length > 0, ...cashAccount(loan.transactionId) }}
                  {...{ today, accountGroups }} contacts={people} symbol={currencySymbol} decimals={decimals} />}
              </div>}
              {history.length > 0 && <AnimatedDetails className="payments" summary={<>{history.length} {locale === "id" ? "pembayaran" : (history.length === 1 ? "repayment" : "repayments")}</>}>
                <ul>{history.map((payment) => <li key={payment.id}><span><time dateTime={payment.date}>{dayLabel(payment.date, true, locale, dateFormat)}</time>{payment.notes ? ` · ${payment.notes}` : ""}</span><span className="payment-amount"><strong className="number">{money(payment.amount)}</strong>
                  {"recordId" in payment && <EditRepayment payment={{ id: payment.id, date: payment.date, amount: payment.amount, notes: payment.notes, ...cashAccount(payment.transactionId) }}
                    title={loan.title} {...{ accountGroups, decimals }} symbol={currencySymbol} />}</span></li>)}</ul>
              </AnimatedDetails>}
            </article>;
          })}
        </StaggeredPanel>;
      })}
    </div>}
  </>;
}
