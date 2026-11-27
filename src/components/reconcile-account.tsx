"use client";

import { useState } from "react";
import { CheckCheck } from "lucide-react";
import { statementBalance } from "@/domain/ledgerBalance";
import { formatMoney, parseMoney, sumMoney } from "@/domain/money";
import { ActionForm, Field, FormModal } from "./forms";
import { dayLabel } from "./page";

type ReviewEntry = Parameters<typeof statementBalance>[0][number] & { label: string };
type Props = { accountId: string; accountName: string; entries: ReviewEntry[]; today: string; symbol: string; decimals: number };

function ReconcileForm({ accountId, entries, today, symbol, decimals, close }: Props & { close: () => void }) {
  const [date, setDate] = useState(today);
  const [bank, setBank] = useState("");
  const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(new Map());
  const review = entries.filter((entry) => !entry.parentTransactionId && entry.date <= date && entry.status !== "reconciled").reverse();
  const checked = new Set(review.filter((entry) => overrides.get(entry.id) ?? (entry.status === "cleared")).map(({ id }) => id));
  const cleared = statementBalance(entries, date, checked);
  const money = (amount: number) => formatMoney(amount, symbol, decimals);
  let difference: number | null = null;
  let inputError = "";
  if (bank.trim()) {
    try { difference = sumMoney([parseMoney(bank, decimals), -cleared]); }
    catch (error) { inputError = error instanceof Error ? error.message : "Enter a valid statement balance."; }
  }

  return <ActionForm operation="reconcile-account" embedded onSuccess={close}>
    <input type="hidden" name="accountId" value={accountId} />
    <div className="form-grid">
      <Field label="Statement date"><input name="date" type="date" required max={today} value={date}
        onChange={(event) => { setDate(event.target.value); setOverrides(new Map()); }} /></Field>
      <Field label="Statement balance"><input name="balance" inputMode="decimal" required value={bank}
        aria-invalid={Boolean(inputError)} onChange={(event) => setBank(event.target.value)} /></Field>
    </div>
    {inputError && <p className="form-error" role="alert">{inputError}</p>}
    <dl className="bank-differences" aria-live="polite">
      <div><dt>Cleared through statement date</dt><dd className="number">{money(cleared)}</dd></div>
      <div><dt>Statement minus cleared</dt><dd className={`number ${difference === 0 ? "color-positive" : ""}`}>{difference === null ? "—" : money(difference)}</dd></div>
    </dl>
    {review.length > 0 ? <div className="reconcile-review" role="region" aria-label="Transactions to match" tabIndex={0}>
      <table className="reconcile-table">
        <thead><tr><th scope="col">Matched</th><th scope="col">Date</th><th scope="col">Transaction</th><th scope="col">Amount</th></tr></thead>
        <tbody>{review.map((entry) => <tr key={entry.id}>
          <td><input type="checkbox" name="clearedId" value={entry.id} checked={checked.has(entry.id)}
            aria-label={`Match ${entry.label} on ${dayLabel(entry.date, true)}`}
            onChange={(event) => {
              const marked = event.target.checked;
              setOverrides((previous) => new Map(previous).set(entry.id, marked));
            }} />{entry.status === "cleared" && !checked.has(entry.id) && <input type="hidden" name="uncheckedId" value={entry.id} />}</td>
          <td><time dateTime={entry.date}>{dayLabel(entry.date)}</time></td><th scope="row">{entry.label}</th><td className="number">{money(entry.amount)}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p className="muted">No transactions to review through this date.</p>}
    <div className="form-footer"><button className="button primary" type="submit" disabled={!date || date > today || difference !== 0}>Save reconciliation</button></div>
  </ActionForm>;
}

export function ReconcileAccount(props: Props) {
  return <FormModal className="button secondary" title={`Reconcile ${props.accountName}`} trigger={<><CheckCheck size={16} /> Reconcile</>}>
    {(close) => <ReconcileForm {...props} close={close} />}
  </FormModal>;
}
