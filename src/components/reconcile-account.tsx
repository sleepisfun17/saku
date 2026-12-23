"use client";

import { useState } from "react";
import { CheckCheck } from "lucide-react";
import { statementBalance } from "@/domain/ledgerBalance";
import { formatMoney, parseMoneyExpression, sumMoney } from "@/domain/money";
import { useLocale } from "@/i18n/client";
import { localizeError } from "@/i18n/errors";
import { ActionForm, Field, FormModal } from "./forms";
import { DateField } from "./date-field";
import { HelpTip } from "./help-tip";
import { RollingMoney } from "./motion";
import { dayLabel } from "./page";

type ReviewEntry = Parameters<typeof statementBalance>[0][number] & { label: string };
type Props = { accountId: string; accountName: string; entries: ReviewEntry[]; today: string; symbol: string; decimals: number };

function ReconcileForm({ accountId, entries, today, symbol, decimals, close }: Props & { close: () => void }) {
  const { locale, t, dateFormat } = useLocale();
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
    try { difference = sumMoney([parseMoneyExpression(bank, decimals, symbol), -cleared]); }
    catch (error) { inputError = error instanceof Error ? localizeError(error, locale) : t.ui.validStatementBalance; }
  }

  return <ActionForm operation="reconcile-account" embedded onSuccess={close}>
    <input type="hidden" name="accountId" value={accountId} />
    <div className="form-grid">
      <Field label={t.reconcile.statementDate}><DateField name="date" required max={today} value={date}
        onChange={(next) => { setDate(next); setOverrides(new Map()); }} /></Field>
      <Field label={t.reconcile.statementBalance}><input name="balance" inputMode="decimal" required value={bank}
        aria-invalid={Boolean(inputError)} onChange={(event) => setBank(event.target.value)} /></Field>
    </div>
    {inputError && <p className="form-error" role="alert">{inputError}</p>}
    <dl className="bank-differences" aria-live="polite">
      <div><dt>{t.reconcile.clearedTotal}</dt><dd><RollingMoney amount={cleared} symbol={symbol} decimals={decimals} /></dd></div>
      <div><dt>{t.reconcile.difference}</dt><dd className={`number ${difference === 0 ? "color-positive" : ""}`}>{difference === null ? "—" : <RollingMoney amount={difference} symbol={symbol} decimals={decimals} />}</dd></div>
    </dl>
    {review.length > 0 ? <div className="reconcile-review" role="region" aria-label={t.reconcile.title} tabIndex={0}>
      <table className="reconcile-table">
        <thead><tr><th scope="col">{locale === "id" ? "Cocok" : "Matched"}</th><th scope="col">{t.common.date}</th><th scope="col">{t.ledger.newTransactionBtn}</th><th scope="col">{t.common.amount}</th></tr></thead>
        <tbody>{review.map((entry) => <tr key={entry.id}>
          <td><input type="checkbox" name="clearedId" value={entry.id} checked={checked.has(entry.id)}
            aria-label={`${entry.label} ${dayLabel(entry.date, true, locale, dateFormat)}`}
            onChange={(event) => {
              const marked = event.target.checked;
              setOverrides((previous) => new Map(previous).set(entry.id, marked));
            }} />{entry.status === "cleared" && !checked.has(entry.id) && <input type="hidden" name="uncheckedId" value={entry.id} />}</td>
          <td><time dateTime={entry.date}>{dayLabel(entry.date, false, locale, dateFormat)}</time></td><th scope="row">{entry.label}</th><td className="number">{money(entry.amount)}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p className="muted">{t.reconcile.noEntries}</p>}
    <div className="form-footer"><button className="button primary" type="submit" disabled={!date || date > today || difference !== 0}>{t.reconcile.finish}</button></div>
  </ActionForm>;
}

export function ReconcileAccount(props: Props) {
  const { t } = useLocale();
  return <><FormModal className="button secondary" title={`${t.reconcile.title} ${props.accountName}`} trigger={<><CheckCheck size={16} /> {t.reconcile.button}</>}>
    {(close) => <ReconcileForm {...props} close={close} />}
  </FormModal><HelpTip topic="reconcile" /></>;
}
