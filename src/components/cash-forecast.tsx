"use client";

import { useState } from "react";
import { CalendarClock, CheckCheck, CircleAlert, ShieldCheck, Wallet } from "lucide-react";
import { projectCashBalance, type ForecastEvent } from "@/domain/cashForecast";
import type { PayCycle } from "@/domain/cycleEngine";
import { formatMoney, parseMoneyExpression, sumMoney } from "@/domain/money";
import { getMessages, type Locale } from "@/i18n";
import { useLocale } from "@/i18n/client";
import { localizeError } from "@/i18n/errors";
import { Field } from "./forms";
import { TipLabel } from "./help-tip";
import { RollingMoney } from "./motion";
import { AnimatePresence, m } from "motion/react";
import { dayLabel, EmptyState } from "./page";

function readAmount(input: string, symbol: string, decimals: number, locale: Locale, minimum?: number) {
  if (!input.trim()) return { value: null, error: "" };
  try {
    const value = parseMoneyExpression(input, decimals, symbol);
    if (minimum !== undefined && value < minimum) return { value: null, error: getMessages(locale).ui.amountZeroOrMore };
    return { value, error: "" };
  } catch (error) {
    return { value: null, error: error instanceof Error ? localizeError(error, locale) : getMessages(locale).ui.validAmount };
  }
}

export function CashForecast({ today, cycle, balance, clearedBalance, events, symbol, decimals }: {
  today: string; cycle: PayCycle; balance: number; clearedBalance: number; events: ForecastEvent[]; symbol: string; decimals: number;
}) {
  const { locale, t, dateFormat } = useLocale();
  const [spending, setSpending] = useState("");
  const [bank, setBank] = useState("");
  const money = (amount: number) => formatMoney(amount, symbol, decimals);
  const bankInput = readAmount(bank, symbol, decimals, locale);
  const spendingInput = readAmount(spending, symbol, decimals, locale, 0);
  const basis = { today, cycle, balance, events };
  const base = projectCashBalance(basis);
  let forecast = base;
  let spendingError = spendingInput.error;
  if (spendingInput.value) {
    try { forecast = projectCashBalance({ ...basis, extraSpending: spendingInput.value }); }
    catch { spendingError = locale === "id" ? "Jumlah terlalu besar untuk diproyeksikan." : "This amount is too large to project."; }
  }
  const compare = (ledger: number) => {
    if (bankInput.value === null) return "—";
    try { return money(sumMoney([bankInput.value, -ledger])); }
    catch { return locale === "id" ? "Jumlah di luar jangkauan" : "Amount outside the supported range"; }
  };

  return <>
    <section className="metrics forecast-metrics" aria-label={t.ui.accountBalances}>
      <article className="metric"><div className="metric-icon lavender"><Wallet size={19} /></div><p>{t.forecast.ledgerBalance}</p>
        <strong className="number"><RollingMoney amount={balance} symbol={symbol} decimals={decimals} /></strong><small>{dayLabel(today, true, locale, dateFormat)}</small></article>
      <article className="metric"><div className="metric-icon mint"><CheckCheck size={19} /></div><p><TipLabel text={t.forecast.clearedBalance} topic="forecastBalances" /></p>
        <strong className="number"><RollingMoney amount={clearedBalance} symbol={symbol} decimals={decimals} /></strong><small>{locale === "id" ? "Transaksi kliring & terekonsiliasi" : "Cleared and reconciled transactions"}</small></article>
      <article className="metric hero-metric"><div className="metric-icon"><CalendarClock size={19} /></div><p>{t.forecast.projectedEnd}</p>
        <strong className="number"><RollingMoney amount={base.projectedBalance} symbol={symbol} decimals={decimals} /></strong><small>{locale === "id" ? "Hingga" : "Through"} {dayLabel(cycle.endDate, true, locale, dateFormat)}</small></article>
      <article className="metric"><div className="metric-icon mint"><ShieldCheck size={19} /></div><p><TipLabel text={t.forecast.safeToSpend} topic="safeToSpend" /></p>
        <strong className="number"><RollingMoney amount={base.safeToSpend} symbol={symbol} decimals={decimals} /></strong><small>{t.forecast.safeHint}</small></article>
    </section>

    <div className="forecast-tools">
      <section className="panel" aria-labelledby="bank-check"><header className="panel-header"><div><h2 id="bank-check">{locale === "id" ? "Cek saldo bank" : "Bank balance check"}</h2>
        <p>{locale === "id" ? "Masukkan saldo yang tampil di aplikasi bank atau dompet Anda." : "Enter the current balance shown by your bank or wallet."}</p></div></header>
        <div className="panel-body form-stack">
          <Field label={locale === "id" ? "Saldo bank hari ini" : "Bank balance today"}><input inputMode="decimal" value={bank} aria-invalid={Boolean(bankInput.error)} onChange={(event) => setBank(event.target.value)} /></Field>
          {bankInput.error && <p className="form-error" role="alert">{bankInput.error}</p>}
          <dl className="bank-differences" aria-live="polite">
            <div><dt>{locale === "id" ? "Bank dikurangi catatan" : "Bank minus ledger"}</dt><dd className="number">{compare(balance)}</dd></div>
            <div><dt>{locale === "id" ? "Bank dikurangi kliring" : "Bank minus cleared"}</dt><dd className="number">{compare(clearedBalance)}</dd></div>
          </dl>
        </div>
      </section>
      <section className="panel" aria-labelledby="spend-check"><header className="panel-header"><div><h2 id="spend-check">{t.forecast.whatIfTitle}</h2>
        <p>{locale === "id" ? "Lihat dampak pengeluaran hari ini terhadap tagihan mendatang." : "See how spending today affects your upcoming payments."}</p></div></header>
        <div className="panel-body form-stack">
          <Field label={t.forecast.whatIfLabel}><input inputMode="decimal" value={spending} aria-invalid={Boolean(spendingError)} onChange={(event) => setSpending(event.target.value)} /></Field>
          {spendingError && <p className="form-error" role="alert">{spendingError}</p>}
          <dl className="bank-differences" aria-live="polite"><div><dt>{t.forecast.projectedEnd}</dt><dd className="number"><RollingMoney amount={forecast.projectedBalance} symbol={symbol} decimals={decimals} /></dd></div></dl>
        </div>
      </section>
    </div>

    <AnimatePresence initial={false}>{forecast.shortfall && <m.p className="form-error forecast-alert" role="status" initial={{ opacity: 0, height: 0, y: -3 }} animate={{ opacity: 1, height: "auto", y: 0 }} exit={{ opacity: 0, height: 0, y: -2 }} transition={{ duration: 0.18 }}><CircleAlert size={18} />
      <span>{t.forecast.shortfallAlert} <strong>{dayLabel(forecast.shortfall.date, true, locale, dateFormat)}</strong> ({money(-forecast.shortfall.balance)})</span>
    </m.p>}</AnimatePresence>

    <section className="panel forecast-section"><header className="panel-header"><div><h2>{t.forecast.timelineTitle}</h2>
      <p>{locale === "id" ? `Proyeksi saldo harian hingga ${dayLabel(cycle.endDate, true, locale, dateFormat)}.` : `Daily balances through ${dayLabel(cycle.endDate, true, locale, dateFormat)}. Past-due or in-window items are counted today.`}</p></div></header>
      {forecast.timeline.length ? <div className="table-scroll"><table className="forecast-table">
        <thead><tr><th scope="col">{t.common.date}</th><th scope="col">{locale === "id" ? "Aktivitas" : "Activity"}</th><th scope="col">{locale === "id" ? "Perubahan" : "Net change"}</th><th scope="col">{t.forecast.projectedBalance}</th></tr></thead>
        <tbody>{forecast.timeline.map(({ date, entries, change, balance }) => <tr key={date}>
          <th scope="row"><time dateTime={date}>{dayLabel(date, false, locale, dateFormat)}</time></th>
          <td>{entries.map(({ id, label }) => <div key={id}>{label}</div>)}</td><td className="number">{money(change)}</td>
          <td className={`number ${balance < 0 ? "color-negative" : ""}`}><strong>{money(balance)}</strong></td>
        </tr>)}</tbody>
      </table></div> : <EmptyState title={t.forecast.timelineEmpty} />}
    </section>
  </>;
}
