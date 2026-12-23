"use client";

import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { formatMoney, formatMoneyInput } from "@/domain/money";
import { DateField } from "./date-field";
import type { UtangDirection } from "@/domain/utangEngine";
import { useLocale } from "@/i18n/client";
import { ActionForm, Field, FormModal } from "./forms";
import { HelpTip } from "./help-tip";
import type { AccountPickerGroup } from "@/db/accountSidebar";
import { accountSelectGroups, CustomSelect } from "./custom-select";

type Option = { id: string; name: string };

function AccountField({ accountGroups, accountId, accountName, required = false }: {
  accountGroups: AccountPickerGroup[]; accountId?: string; accountName?: string; required?: boolean;
}) {
  const { t } = useLocale();
  const label = required ? t.loans.paymentAccount : t.loans.ledgerAccount;
  return <Field label={label}><CustomSelect name="accountId"
    ariaLabel={label} defaultValue={accountId ?? ""}
    options={[{ value: "", label: required ? t.loans.choosePaymentAccount : t.loans.trackLoanOnly },
      // An entry can stay in an account that is now closed or tracked as a loan.
      ...(accountId && accountName && !accountGroups.some(({ accounts }) => accounts.some(({ id }) => id === accountId))
        ? [{ value: accountId, label: accountName }] : [])]}
    groups={accountSelectGroups(accountGroups)} /></Field>;
}

function ContactFields({ contacts, initial }: { contacts: Option[]; initial?: string }) {
  const { t } = useLocale();
  const [contact, setContact] = useState(initial ?? contacts[0]?.id ?? "new");
  return <div className="form-stack">
    <Field label={t.loans.contact}><CustomSelect name="contactId" ariaLabel={t.loans.contact} value={contact}
      options={[...contacts.map(({ id, name }) => ({ value: id, label: name })), { value: "new", label: t.loans.newContact }]}
      onChange={setContact} /></Field>
    {contact === "new" && <Field label={t.loans.contactName}><input name="contactName" required /></Field>}
  </div>;
}

function DirectionField({ initial = "lent" }: { initial?: UtangDirection }) {
  const { t } = useLocale();
  return <Field label={t.loans.direction}><CustomSelect name="direction" ariaLabel={t.loans.direction} defaultValue={initial}
    options={[{ value: "lent", label: t.loans.iLent }, { value: "borrowed", label: t.loans.iBorrowed }]} /></Field>;
}

type LoanDetails = {
  id: string; title: string; contactId: string; direction: UtangDirection; principalAmount: number; createdDate: string; dueDate: string | null;
  notes: string; accountId?: string; accountName?: string; hasPayments: boolean;
};

function LoanFields({ today, accountGroups, contacts, loan, principal }: {
  today: string; accountGroups: AccountPickerGroup[]; contacts: Option[]; loan?: LoanDetails; principal?: string;
}) {
  const { t } = useLocale();
  return <>
    <div className="form-grid">{!loan?.hasPayments && <DirectionField initial={loan?.direction} />}<ContactFields contacts={contacts} initial={loan?.contactId} /></div>
    <div className="form-grid"><Field label={t.loans.loanTitle}><input name="title" required defaultValue={loan?.title} /></Field>
      <Field label={t.loans.principal}><input name="amount" inputMode="decimal" required defaultValue={principal} /></Field></div>
    <div className="form-grid"><Field label={t.loans.loanDate}><DateField name="date" defaultValue={loan?.createdDate ?? today} required /></Field>
      <Field label={t.loans.dueDate}><DateField name="dueDate" defaultValue={loan?.dueDate ?? ""} /></Field></div>
    <AccountField accountGroups={accountGroups} accountId={loan?.accountId} accountName={loan?.accountName} />
    <Field label={t.common.notes}><textarea name="notes" rows={2} defaultValue={loan?.notes} /></Field>
  </>;
}

export function TrackAccount({ account, contacts, linked, symbol, decimals }: {
  account: Option & { balance: number; onBudget: boolean }; contacts: Option[]; symbol: string; decimals: number;
  linked?: { contactId: string; direction: UtangDirection; dueDate: string | null };
}) {
  const { locale, t } = useLocale();
  const title = linked ? t.loans.editLoanLink : t.loans.trackAsLoan;
  return <><FormModal className="button secondary track-account" title={title} trigger={title} aria-label={`${title} ${account.name}`}>
    {(close) => <div className="form-stack">
      <ActionForm operation="link-utang-account" label={linked ? t.loans.saveLink : t.loans.trackAccount} onSuccess={close}>
        <input type="hidden" name="accountId" value={account.id} />
        <p><strong>{account.name}</strong> <span className="number muted">{formatMoney(account.balance, symbol, decimals)}</span></p>
        <p className="muted">{locale === "id"
          ? "Gunakan akun khusus untuk satu utang/piutang. Mutasinya menentukan sisa tagihan dan riwayat pembayaran."
          : "Use a dedicated account for one debt. Its ledger sets the amount owed and supplies repayment history."}</p>
        <p className="muted">{account.onBudget
          ? (locale === "id"
            ? "Saldo akun ini tetap dihitung dalam dana anggaran. Untuk memisahkannya, buat akun luar anggaran."
            : "This account’s balance will still count toward envelope funds. To keep a debt separate, create an off-budget account and link that account.")
          : (locale === "id"
            ? "Saldo akun ini berada di luar dana anggaran, namun tetap bisa diproyeksikan."
            : "This account’s balance stays outside envelope funds. You can still forecast it while the account is open.")}</p>
        <div className="form-grid"><DirectionField initial={linked?.direction ?? (account.balance < 0 ? "borrowed" : "lent")} />
          <ContactFields contacts={contacts} initial={linked?.contactId} /></div>
        <Field label={t.loans.dueDate}><DateField name="dueDate" defaultValue={linked?.dueDate ?? ""} /></Field>
      </ActionForm>
      {linked && <ActionForm operation="unlink-utang-account" embedded onSuccess={close}>
        <input type="hidden" name="accountId" value={account.id} />
        <div className="form-footer"><button type="submit" className="button secondary">{t.loans.stopTracking}</button></div>
      </ActionForm>}
    </div>}
  </FormModal><HelpTip topic="trackAsUtang" /></>;
}

export function NewLoan({ today, accountGroups, contacts }: { today: string; accountGroups: AccountPickerGroup[]; contacts: Option[] }) {
  const { t } = useLocale();
  return <FormModal className="button primary" title={t.loans.newLoanTitle} trigger={<><Plus size={17} /> {t.loans.newLoanBtn}</>}>
    {(close) => <ActionForm operation="loan" label={t.loans.createLoan} onSuccess={close}><LoanFields {...{ today, accountGroups, contacts }} /></ActionForm>}
  </FormModal>;
}

function DeleteForm({ operation, id, label, note, close }: { operation: string; id: string; label: string; note: string; close: () => void }) {
  return <ActionForm danger operation={operation} label={label} onSuccess={close}>
    <input type="hidden" name="id" value={id} />
    <p className="muted">{note}</p>
  </ActionForm>;
}

export function EditLoan({ loan, today, accountGroups, contacts, symbol, decimals }: {
  loan: LoanDetails; today: string; accountGroups: AccountPickerGroup[]; contacts: Option[]; symbol: string; decimals: number;
}) {
  const { t } = useLocale();
  return <FormModal className="button subtle" title={t.loans.editLoan} trigger={t.common.edit} aria-label={`${t.common.edit} ${loan.title}`}>
    {(close) => <div className="form-stack">
      <ActionForm operation="loan-update" label={t.loans.saveLoan} onSuccess={close}>
        <input type="hidden" name="id" value={loan.id} />
        <LoanFields {...{ today, accountGroups, contacts, loan }} principal={formatMoneyInput(loan.principalAmount, symbol, decimals)} />
      </ActionForm>
      <hr />
      <DeleteForm operation="loan-delete" id={loan.id} label={t.loans.deleteLoan} note={t.loans.deleteLoanNote} close={close} />
    </div>}
  </FormModal>;
}

export function EditRepayment({ payment, title, accountGroups, symbol, decimals }: {
  payment: { id: string; date: string; amount: number; notes: string; accountId?: string; accountName?: string };
  title: string; accountGroups: AccountPickerGroup[]; symbol: string; decimals: number;
}) {
  const { t, formatDate } = useLocale();
  return <FormModal className="icon-button" title={t.loans.editPayment} trigger={<Pencil size={14} />}
    aria-label={`${t.loans.editPayment} ${title} ${formatDate(payment.date)}`}>
    {(close) => <div className="form-stack">
      <ActionForm operation="repay-update" label={t.loans.savePayment} onSuccess={close}>
        <input type="hidden" name="id" value={payment.id} />
        <p className="muted">{title}</p>
        <div className="form-grid"><Field label={t.common.amount}><input name="amount" inputMode="decimal" required
          defaultValue={formatMoneyInput(payment.amount, symbol, decimals)} /></Field>
          <Field label={t.loans.paymentDate}><DateField name="date" required defaultValue={payment.date} /></Field></div>
        <AccountField accountGroups={accountGroups} accountId={payment.accountId} accountName={payment.accountName} />
        <Field label={t.common.notes}><input name="notes" defaultValue={payment.notes} /></Field>
      </ActionForm>
      <hr />
      <DeleteForm operation="repay-delete" id={payment.id} label={t.loans.deletePayment} note={t.loans.deletePaymentNote} close={close} />
    </div>}
  </FormModal>;
}

export function Repayment({ id, title, today, accountGroups, accountId, remaining, symbol, decimals, settle = false, trackedAccount = false }: {
  id: string; title: string; today: string; accountGroups: AccountPickerGroup[]; accountId?: string; remaining: number; symbol: string; decimals: number;
  settle?: boolean; trackedAccount?: boolean;
}) {
  const { t } = useLocale();
  const heading = settle ? t.loans.settleBtn : t.loans.repayBtn;
  return <FormModal className={`button ${settle ? "subtle" : "secondary"}`} title={heading} trigger={heading} aria-label={`${heading} ${title}`}>
    {(close) => <ActionForm operation={trackedAccount ? "repay-utang-account" : "repay"} label={heading} onSuccess={close}>
      <input name="id" type="hidden" value={id} />
      <p className="muted">{title}</p>
      <div className="form-grid"><Field label={t.common.amount}><input name="amount" inputMode="decimal" required readOnly={settle}
        defaultValue={settle ? formatMoneyInput(remaining, symbol, decimals) : ""} /></Field>
        <Field label={t.loans.paymentDate}><DateField name="date" required defaultValue={today} /></Field></div>
      <AccountField accountGroups={accountGroups} accountId={accountId} required={trackedAccount} />
      <Field label={t.common.notes}><input name="notes" /></Field>
    </ActionForm>}
  </FormModal>;
}
