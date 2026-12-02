import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Scale } from "lucide-react";
import { budgetDatabase, readSettings } from "@/db";
import { accountUtangLoans } from "@/db/accountUtang";
import { accountPickerGroups } from "@/db/accountSidebar";
import { contacts, transactions, utangPayments, utangRecords } from "@/db/schema";
import { localDate } from "@/domain/cycleEngine";
import { formatMoney } from "@/domain/money";
import { summarizeUtang } from "@/domain/utangEngine";
import { EmptyState, PageHeader } from "@/components/page";
import { NewLoan, Repayment } from "@/components/utang-controls";

export const metadata = { title: "Utang" };

export default function UtangPage() {
  const database = budgetDatabase();
  const { db } = database;
  const { currencySymbol, currencyDecimals: decimals, timeZone } = readSettings(database);
  const today = localDate(timeZone);
  const tracked = accountUtangLoans(database);
  const trackedIds = new Set(tracked.map(({ accountId }) => accountId));
  const accountGroups = accountPickerGroups(database)
    .map((group) => ({ ...group, accounts: group.accounts.filter(({ id }) => !trackedIds.has(id)) }))
    .filter(({ accounts }) => accounts.length > 0);
  const people = db.select().from(contacts).orderBy(contacts.name).all();
  const payments = db.select().from(utangPayments).orderBy(utangPayments.date).all().reverse();
  const cashAccounts = new Map(db.select({ id: transactions.id, accountId: transactions.accountId }).from(transactions).all().map(({ id, accountId }) => [id, accountId]));
  const manual = db.select().from(utangRecords).all().map((loan) => ({
    ...loan, account: null, cashAccountId: loan.transactionId ? cashAccounts.get(loan.transactionId) : undefined,
    history: payments.filter(({ recordId }) => recordId === loan.id),
  }));
  const loans = [...manual, ...tracked.map((loan) => ({ ...loan, id: loan.accountId, title: loan.account.name,
    createdDate: loan.firstAdvance, notes: "", cashAccountId: undefined, history: loan.payments.toReversed(),
  }))].sort((left, right) => (right.createdDate ?? "").localeCompare(left.createdDate ?? ""));
  const { owedToMe, iOwe, netPosition } = summarizeUtang(loans);
  const money = (amount: number) => formatMoney(amount, currencySymbol, decimals);
  return <>
    <PageHeader title="Utang" description="Keep track of what people owe you and what you owe them." actions={<NewLoan today={today} accountGroups={accountGroups} contacts={people} />} />
    <section className="metrics" aria-label="Loan totals">
      <article className="metric"><div className="metric-icon mint"><ArrowDownLeft size={21} /></div><p>Owed to me</p><strong className="number">{money(owedToMe)}</strong></article>
      <article className="metric"><div className="metric-icon peach"><ArrowUpRight size={21} /></div><p>I owe</p><strong className="number">{money(iOwe)}</strong></article>
      <article className="metric hero-metric"><div className="metric-icon"><Scale size={20} /></div><p>Net position</p><strong className="number">{money(netPosition)}</strong></article>
    </section>
    {!loans.length ? <section className="panel"><EmptyState title="No loans recorded">Add a loan or <Link className="text-link" href="/settings#accounts">track a dedicated account</Link>.</EmptyState></section> : <div className="loans-list">
      {people.map((person) => {
        const records = loans.filter(({ contactId }) => contactId === person.id);
        if (!records.length) return null;
        const summary = summarizeUtang(records);
        return <section className="panel" key={person.id}>
          <header className="panel-header person-header"><div className="person"><div className="avatar">{person.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("")}</div>
            <div><h2>{person.name}</h2><p>{money(summary.owedToMe)} owed to you · {money(summary.iOwe)} you owe</p></div></div></header>
          {records.map((loan) => {
            const { history } = loan;
            const direction = loan.direction === "lent" ? "Lent" : "Borrowed";
            const controls = { id: loan.id, title: loan.title, today, accountGroups, accountId: loan.cashAccountId,
              remaining: loan.remainingAmount, decimals, trackedAccount: Boolean(loan.account) };
            const canRepay = loan.status !== "settled" && (!loan.account || (!loan.account.closed && accountGroups.length > 0));
            return <article className="loan-row" key={loan.account ? `account:${loan.id}` : loan.id}>
              <div className="loan-info"><div><h3>{loan.title}</h3><span className={`pill status ${loan.status}`}>{loan.status}</span></div>
                <p>{loan.account ? <>{direction} · <Link className="text-link" href={`/ledger?account=${encodeURIComponent(loan.account.id)}`}>Linked account</Link></>
                  : `${direction} ${money(loan.principalAmount)} on ${loan.createdDate}`}{loan.dueDate ? ` · Due ${loan.dueDate}` : ""}</p>
                {loan.notes && <p>{loan.notes}</p>}</div>
              <div className="loan-balance"><strong className="number">{money(loan.remainingAmount)}</strong><span>Remaining</span></div>
              {canRepay && <div className="loan-actions"><Repayment {...controls} /><Repayment {...controls} settle /></div>}
              {history.length > 0 && <details className="payments"><summary>{history.length} {history.length === 1 ? "repayment" : "repayments"}</summary>
                <ul>{history.map((payment) => <li key={payment.id}><span>{payment.date}{payment.notes ? ` · ${payment.notes}` : ""}</span><strong className="number">{money(payment.amount)}</strong></li>)}</ul>
              </details>}
            </article>;
          })}
        </section>;
      })}
    </div>}
  </>;
}
