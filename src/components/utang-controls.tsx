"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { formatMoney } from "@/domain/money";
import type { UtangDirection } from "@/domain/utangEngine";
import { ActionForm, Field, FormModal } from "./forms";
import type { AccountPickerGroup } from "@/db/accountSidebar";
import { accountSelectGroups, CustomSelect } from "./custom-select";

type Option = { id: string; name: string };

function AccountField({ accountGroups, accountId, required = false }: { accountGroups: AccountPickerGroup[]; accountId?: string; required?: boolean }) {
  return <Field label={required ? "Payment account" : "Ledger account"}><CustomSelect name="accountId"
    ariaLabel={required ? "Payment account" : "Ledger account"} defaultValue={accountId ?? ""}
    options={[{ value: "", label: required ? "Choose a wallet or bank account" : "Track as a loan only" }]}
    groups={accountSelectGroups(accountGroups)} /></Field>;
}

function ContactFields({ contacts, initial }: { contacts: Option[]; initial?: string }) {
  const [contact, setContact] = useState(initial ?? contacts[0]?.id ?? "new");
  return <div className="form-stack">
    <Field label="Contact"><CustomSelect name="contactId" ariaLabel="Contact" value={contact}
      options={[...contacts.map(({ id, name }) => ({ value: id, label: name })), { value: "new", label: "New contact" }]}
      onChange={setContact} /></Field>
    {contact === "new" && <Field label="Contact name"><input name="contactName" required /></Field>}
  </div>;
}

function DirectionField({ initial = "lent" }: { initial?: UtangDirection }) {
  return <Field label="Direction"><CustomSelect name="direction" ariaLabel="Direction" defaultValue={initial}
    options={[{ value: "lent", label: "I lent money" }, { value: "borrowed", label: "I borrowed money" }]} /></Field>;
}

function LoanFields({ today, accountGroups, contacts }: { today: string; accountGroups: AccountPickerGroup[]; contacts: Option[] }) {
  return <>
    <div className="form-grid"><DirectionField /><ContactFields contacts={contacts} /></div>
    <div className="form-grid"><Field label="Loan title"><input name="title" required /></Field>
      <Field label="Principal"><input name="amount" inputMode="decimal" required /></Field></div>
    <div className="form-grid"><Field label="Loan date"><input name="date" type="date" defaultValue={today} required /></Field>
      <Field label="Due date"><input name="dueDate" type="date" /></Field></div>
    <AccountField accountGroups={accountGroups} />
    <Field label="Notes"><textarea name="notes" rows={2} /></Field>
  </>;
}

export function TrackAccount({ account, contacts, linked, symbol, decimals }: {
  account: Option & { balance: number; onBudget: boolean }; contacts: Option[]; symbol: string; decimals: number;
  linked?: { contactId: string; direction: UtangDirection; dueDate: string | null };
}) {
  const title = linked ? "Edit Utang link" : "Track as Utang";
  return <FormModal className="button secondary track-account" title={title} trigger={title} aria-label={`${title} for ${account.name}`}>
    {(close) => <div className="form-stack">
      <ActionForm operation="link-utang-account" label={linked ? "Save link" : "Track account"} onSuccess={close}>
        <input type="hidden" name="accountId" value={account.id} />
        <p><strong>{account.name}</strong> <span className="number muted">{formatMoney(account.balance, symbol, decimals)}</span></p>
        <p className="muted">Use a dedicated account for one debt. Its ledger sets the amount owed and supplies repayment history.</p>
        <p className="muted">{account.onBudget
          ? "This account’s balance will still count toward envelope funds. To keep a debt separate, create an off-budget account and link that account."
          : "This account’s balance stays outside envelope funds. You can still forecast it while the account is open."}</p>
        <div className="form-grid"><DirectionField initial={linked?.direction ?? (account.balance < 0 ? "borrowed" : "lent")} />
          <ContactFields contacts={contacts} initial={linked?.contactId} /></div>
        <Field label="Due date"><input name="dueDate" type="date" defaultValue={linked?.dueDate ?? ""} /></Field>
      </ActionForm>
      {linked && <ActionForm operation="unlink-utang-account" embedded onSuccess={close}>
        <input type="hidden" name="accountId" value={account.id} />
        <div className="form-footer"><button type="submit" className="button secondary">Stop tracking</button></div>
      </ActionForm>}
    </div>}
  </FormModal>;
}

export function NewLoan({ today, accountGroups, contacts }: { today: string; accountGroups: AccountPickerGroup[]; contacts: Option[] }) {
  return <FormModal className="button primary" title="New loan" trigger={<><Plus size={17} /> New loan</>}>
    {(close) => <ActionForm operation="loan" label="Create loan" onSuccess={close}><LoanFields {...{ today, accountGroups, contacts }} /></ActionForm>}
  </FormModal>;
}

export function Repayment({ id, title, today, accountGroups, accountId, remaining, decimals, settle = false, trackedAccount = false }: {
  id: string; title: string; today: string; accountGroups: AccountPickerGroup[]; accountId?: string; remaining: number; decimals: number;
  settle?: boolean; trackedAccount?: boolean;
}) {
  const heading = settle ? "Settle loan" : "Log repayment";
  return <FormModal className={`button ${settle ? "subtle" : "secondary"}`} title={heading} trigger={heading} aria-label={`${heading} for ${title}`}>
    {(close) => <ActionForm operation={trackedAccount ? "repay-utang-account" : "repay"} label={heading} onSuccess={close}>
      <input name="id" type="hidden" value={id} />
      <p className="muted">{title}</p>
      <div className="form-grid"><Field label="Amount"><input name="amount" inputMode="decimal" required readOnly={settle}
        defaultValue={settle ? formatMoney(remaining, "", decimals, false) : ""} /></Field>
        <Field label="Payment date"><input name="date" type="date" required defaultValue={today} /></Field></div>
      <AccountField accountGroups={accountGroups} accountId={accountId} required={trackedAccount} />
      <Field label="Notes"><input name="notes" /></Field>
    </ActionForm>}
  </FormModal>;
}
