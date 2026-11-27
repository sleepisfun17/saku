"use client";

import { useState } from "react";
import { CalendarClock, CheckCheck, CircleAlert, ShieldCheck, Wallet } from "lucide-react";
import { projectCashBalance, type ForecastEvent } from "@/domain/cashForecast";
import type { PayCycle } from "@/domain/cycleEngine";
import { formatMoney, parseMoney, sumMoney } from "@/domain/money";
import { Field } from "./forms";
import { dayLabel, EmptyState } from "./page";

function readAmount(input: string, decimals: number, minimum?: number) {
  if (!input.trim()) return { value: null, error: "" };
  try {
    const value = parseMoney(input, decimals);
    if (minimum !== undefined && value < minimum) return { value: null, error: "Enter an amount of zero or more." };
    return { value, error: "" };
  } catch (error) {
    return { value: null, error: error instanceof Error ? error.message : "Enter a valid amount." };
  }
}

export function CashForecast({ today, cycle, balance, clearedBalance, events, symbol, decimals }: {
  today: string; cycle: PayCycle; balance: number; clearedBalance: number; events: ForecastEvent[]; symbol: string; decimals: number;
}) {
  const [spending, setSpending] = useState("");
  const [bank, setBank] = useState("");
  const money = (amount: number) => formatMoney(amount, symbol, decimals);
  const bankInput = readAmount(bank, decimals);
  const spendingInput = readAmount(spending, decimals, 0);
  const basis = { today, cycle, balance, events };
  const base = projectCashBalance(basis);
  let forecast = base;
  let spendingError = spendingInput.error;
  if (spendingInput.value) {
    try { forecast = projectCashBalance({ ...basis, extraSpending: spendingInput.value }); }
    catch { spendingError = "This amount is too large to project."; }
  }
  const compare = (ledger: number) => {
    if (bankInput.value === null) return "—";
    try { return money(sumMoney([bankInput.value, -ledger])); }
    catch { return "Amount outside the supported range"; }
  };

  return <>
    <section className="metrics forecast-metrics" aria-label="Account balances">
      <article className="metric"><div className="metric-icon lavender"><Wallet size={19} /></div><p>Ledger balance today</p>
        <strong className="number">{money(balance)}</strong><small>{dayLabel(today, true)}</small></article>
      <article className="metric"><div className="metric-icon mint"><CheckCheck size={19} /></div><p>Cleared balance today</p>
        <strong className="number">{money(clearedBalance)}</strong><small>Cleared and reconciled transactions</small></article>
      <article className="metric hero-metric"><div className="metric-icon"><CalendarClock size={19} /></div><p>Projected at cycle end</p>
        <strong className="number">{money(base.projectedBalance)}</strong><small>Through {dayLabel(cycle.endDate, true)}</small></article>
      <article className="metric"><div className="metric-icon mint"><ShieldCheck size={19} /></div><p>Safe to spend before payday</p>
        <strong className="number">{money(base.safeToSpend)}</strong><small>Based on the lowest projected cash balance</small></article>
    </section>

    <div className="forecast-tools">
      <section className="panel" aria-labelledby="bank-check"><header className="panel-header"><div><h2 id="bank-check">Bank balance check</h2>
        <p>Enter the current balance shown by your bank or wallet.</p></div></header>
        <div className="panel-body form-stack">
          <Field label="Bank balance today"><input inputMode="decimal" value={bank} aria-invalid={Boolean(bankInput.error)} onChange={(event) => setBank(event.target.value)} /></Field>
          {bankInput.error && <p className="form-error" role="alert">{bankInput.error}</p>}
          <dl className="bank-differences" aria-live="polite">
            <div><dt>Bank minus ledger</dt><dd className="number">{compare(balance)}</dd></div>
            <div><dt>Bank minus cleared</dt><dd className="number">{compare(clearedBalance)}</dd></div>
          </dl>
        </div>
      </section>
      <section className="panel" aria-labelledby="spend-check"><header className="panel-header"><div><h2 id="spend-check">What-if spending</h2>
        <p>See how spending today affects your upcoming payments.</p></div></header>
        <div className="panel-body form-stack">
          <Field label="Extra spending today"><input inputMode="decimal" value={spending} aria-invalid={Boolean(spendingError)} onChange={(event) => setSpending(event.target.value)} /></Field>
          {spendingError && <p className="form-error" role="alert">{spendingError}</p>}
          <dl className="bank-differences" aria-live="polite"><div><dt>Balance at cycle end</dt><dd className="number">{money(forecast.projectedBalance)}</dd></div></dl>
        </div>
      </section>
    </div>

    {forecast.shortfall && <p className="form-error forecast-alert" role="status"><CircleAlert size={18} />
      <span>{spendingInput.value && !spendingError ? "With that spending, the account" : "The account"} is projected to be <strong>{money(-forecast.shortfall.balance)} short</strong> on <strong>{dayLabel(forecast.shortfall.date, true)}</strong>.</span>
    </p>}

    <section className="panel forecast-section"><header className="panel-header"><div><h2>Projected cash flow</h2><p>Daily balances through {dayLabel(cycle.endDate, true)}. Past-due items are counted today.</p></div></header>
      {forecast.timeline.length ? <div className="table-scroll"><table className="forecast-table">
        <thead><tr><th scope="col">Date</th><th scope="col">Activity</th><th scope="col">Net change</th><th scope="col">Projected balance</th></tr></thead>
        <tbody>{forecast.timeline.map(({ date, entries, change, balance }) => <tr key={date}>
          <th scope="row"><time dateTime={date}>{dayLabel(date)}</time></th>
          <td>{entries.map(({ id, label }) => <div key={id}>{label}</div>)}</td><td className="number">{money(change)}</td>
          <td className={`number ${balance < 0 ? "color-negative" : ""}`}><strong>{money(balance)}</strong></td>
        </tr>)}</tbody>
      </table></div> : <EmptyState title="No upcoming activity in this cycle" />}
    </section>
  </>;
}
