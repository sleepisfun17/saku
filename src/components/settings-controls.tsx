"use client";

import { Plus } from "lucide-react";
import type { cycleSettings } from "@/db/schema";
import { ActionForm, Field, FormModal } from "./forms";

type Settings = typeof cycleSettings.$inferSelect;
export const accountTypeLabels = {
  cash: "Cash", checking: "Checking", e_wallet: "E-wallet", credit_card: "Credit card",
  savings: "Savings", investment: "Investment", other: "Other",
};

export function CycleSettingsFields({ settings, scaleLocked }: { settings: Settings; scaleLocked: boolean }) {
  return <ActionForm operation="settings" className="form-stack panel-body" label="Save settings">
    <div className="form-grid">
      <Field label="Payday of the month" hint="Shorter months use their last day."><input name="paydayDay" type="number" min={1} max={31} required defaultValue={settings.paydayDay} /></Field>
      <Field label="Weekend payday"><select name="weekendRule" defaultValue={settings.weekendRule}>
        <option value="exact">Keep the exact date</option><option value="previous_friday">Move to the previous Friday</option><option value="next_monday">Move to the next Monday</option>
      </select></Field>
      <Field label="Holiday payday"><select name="holidayRule" defaultValue={settings.holidayRule}>
        <option value="exact">Keep the scheduled date</option><option value="previous_business_day">Move to the previous business day</option>
        <option value="next_business_day">Move to the next business day</option>
      </select></Field>
      <Field label="Holiday dates" hint="Enter one YYYY-MM-DD date per line. Weekend rules apply first.">
        <textarea name="holidays" rows={3} defaultValue={settings.holidays.join("\n")} placeholder="2026-12-25" maxLength={12000} />
      </Field>
      <Field label="Apply payday to" hint="Rebuilding past cycles recalculates reports using transaction dates and keeps allocations attached to their cycles.">
        <select name="cycleScope" defaultValue="transition"><option value="transition">Current end date and upcoming cycles</option>
          <option value="all">All cycles, including past cycles</option></select>
      </Field>
      <Field label="Currency symbol"><input name="currencySymbol" maxLength={8} required defaultValue={settings.currencySymbol} /></Field>
      <Field label="Decimal places" hint={scaleLocked ? "Precision is fixed after recording money." : "Use 0 for JPY or IDR, or 2 for USD or EUR."}>
        <select name={scaleLocked ? undefined : "currencyDecimals"} defaultValue={settings.currencyDecimals} disabled={scaleLocked}>
          <option value="0">0 decimals</option><option value="1">1 decimal</option><option value="2">2 decimals</option>
        </select>{scaleLocked && <input type="hidden" name="currencyDecimals" value={settings.currencyDecimals} />}
      </Field>
      <Field label="Time zone"><input name="timeZone" required defaultValue={settings.timeZone} placeholder="Asia/Tokyo" /></Field>
    </div>
  </ActionForm>;
}

export function AddAccount() {
  return <FormModal className="button primary" title="New account" trigger={<><Plus size={16} /> Account</>}>
    {(close) => <ActionForm operation="account" label="Add account" onSuccess={close}>
      <Field label="Account name"><input name="name" required /></Field>
      <Field label="Account type"><select name="type" defaultValue="checking">{Object.entries(accountTypeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
      <Field label="Budget scope"><select name="scope"><option value="on">On budget</option><option value="off">Off budget</option></select></Field>
    </ActionForm>}
  </FormModal>;
}

type Option = { id: string; name: string };
export function PayeeRuleForm({ payees, categories, rule }: { payees: Option[]; categories: Option[]; rule?: { payeeId: string; categoryId: string } }) {
  return <ActionForm operation="payee-rule" label={rule ? "Update rule" : "Save rule"} className="form-stack panel-body">
    <div className="form-grid">
      <Field label="Payee"><select name="payeeId" defaultValue={rule?.payeeId ?? ""} required>
        <option value="">Choose a payee</option>{payees.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></Field>
      <Field label="Assign category"><select name="categoryId" defaultValue={rule?.categoryId ?? ""}>
        <option value="">Remove rule</option>{categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></Field>
    </div>
  </ActionForm>;
}
