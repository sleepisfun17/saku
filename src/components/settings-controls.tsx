"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import type { cycleSettings } from "@/db/schema";
import type { HolidayCountry } from "@/domain/cycleEngine";
import { ActionForm, Field, FormModal } from "./forms";
import { CustomSelect } from "./custom-select";

type Settings = typeof cycleSettings.$inferSelect;
export const accountTypeLabels = {
  cash: "Cash", checking: "Checking", e_wallet: "E-wallet", credit_card: "Credit card",
  savings: "Savings", investment: "Investment", other: "Other",
};

const currencyPresets = {
  JPY: { label: "Japanese yen", symbol: "¥", decimals: 0 },
  IDR: { label: "Indonesian rupiah", symbol: "Rp", decimals: 0 },
  USD: { label: "US dollar", symbol: "$", decimals: 2 },
  EUR: { label: "Euro", symbol: "€", decimals: 2 },
};
type CurrencyPreset = keyof typeof currencyPresets;

export function CycleSettingsFields({ settings, scaleLocked }: { settings: Settings; scaleLocked: boolean }) {
  const [holidayCountry, setHolidayCountry] = useState(settings.holidayCountry);
  const [symbol, setSymbol] = useState(settings.currencySymbol);
  const [decimals, setDecimals] = useState(settings.currencyDecimals);
  const [preset, setPreset] = useState(Object.entries(currencyPresets).find(([, value]) =>
    value.symbol === settings.currencySymbol && value.decimals === settings.currencyDecimals)?.[0] ?? "custom");
  const hasSavedCalendar = holidayCountry === settings.holidayCountry && settings.publicHolidays.length > 0;
  const calendarYears = hasSavedCalendar
    ? `${settings.publicHolidays[0].slice(0, 4)}–${settings.publicHolidays.at(-1)!.slice(0, 4)}` : null;
  return <ActionForm operation="settings" className="form-stack panel-body" label="Save settings">
    <div className="form-grid">
      <Field label="Payday of the month" hint="Shorter months use their last day."><input name="paydayDay" type="number" min={1} max={31} required defaultValue={settings.paydayDay} /></Field>
      <Field label="Weekend payday"><CustomSelect name="weekendRule" ariaLabel="Weekend payday" defaultValue={settings.weekendRule}
        options={[
          { value: "exact", label: "Keep the exact date" },
          { value: "previous_friday", label: "Move to the previous Friday" },
          { value: "next_monday", label: "Move to the next Monday" },
        ]} /></Field>
      <Field label="Holiday payday"><CustomSelect name="holidayRule" ariaLabel="Holiday payday" defaultValue={settings.holidayRule}
        options={[
          { value: "exact", label: "Keep the scheduled date" },
          { value: "previous_business_day", label: "Move to the previous business day" },
          { value: "next_business_day", label: "Move to the next business day" },
        ]} /></Field>
      <Field label="Holiday calendar" hint={calendarYears ? `Public holidays loaded for ${calendarYears}.` : undefined}>
        <CustomSelect name="holidayCountry" ariaLabel="Holiday calendar" value={holidayCountry}
          options={[
            { value: "manual", label: "Custom dates only" },
            { value: "JP", label: "Japan" },
            { value: "ID", label: "Indonesia" },
          ]}
          onChange={(next) => setHolidayCountry(next as HolidayCountry)} />
      </Field>
      {holidayCountry === "JP" && hasSavedCalendar && <label className="checkbox-label">
        <input type="checkbox" name="refreshHolidays" /> Refresh Japan’s public holidays on save
      </label>}
      {holidayCountry === "ID" && <p className="muted">The Indonesia calendar covers 2026–2027 national holidays. Add any cuti bersama your employer observes below.</p>}
      <Field label="Custom holiday dates" hint="Add employer or bank closures, one YYYY-MM-DD date per line. Weekend rules apply first.">
        <textarea name="holidays" rows={3} defaultValue={settings.holidays.join("\n")} placeholder="2026-12-25" maxLength={12000} />
      </Field>
      <Field label="Apply payday to" hint="Rebuilding past cycles recalculates reports using transaction dates and keeps allocations attached to their cycles.">
        <CustomSelect name="cycleScope" ariaLabel="Apply payday to" defaultValue="transition"
          options={[
            { value: "transition", label: "Current end date and upcoming cycles" },
            { value: "all", label: "All cycles, including past cycles" },
          ]} />
      </Field>
      <Field label="Currency preset" hint="Sets the display currency for this budget.">
        <CustomSelect ariaLabel="Currency preset" value={preset}
          options={[
            ...Object.entries(currencyPresets).map(([code, value]) => ({
              value: code,
              label: `${code} · ${value.label}`,
              disabled: scaleLocked && value.decimals !== decimals,
            })),
            { value: "custom", label: "Custom" },
          ]}
          onChange={(code) => {
            setPreset(code);
            if (code === "custom") return;
            const currency = currencyPresets[code as CurrencyPreset];
            setSymbol(currency.symbol);
            if (!scaleLocked) setDecimals(currency.decimals);
          }} />
      </Field>
      <Field label="Currency symbol"><input name="currencySymbol" maxLength={8} required value={symbol}
        onChange={(event) => { setSymbol(event.target.value); setPreset("custom"); }} /></Field>
      <Field label="Decimal places" hint={scaleLocked ? "Precision is fixed after recording money." : "Use 0 for JPY or IDR, or 2 for USD or EUR."}>
        <CustomSelect name={scaleLocked ? undefined : "currencyDecimals"} ariaLabel="Decimal places"
          value={String(decimals)} disabled={scaleLocked}
          options={[
            { value: "0", label: "0 decimals" },
            { value: "1", label: "1 decimal" },
            { value: "2", label: "2 decimals" },
          ]}
          onChange={(next) => { setDecimals(Number(next)); setPreset("custom"); }} />
        {scaleLocked && <input type="hidden" name="currencyDecimals" value={decimals} />}
      </Field>
      <Field label="Time zone"><input name="timeZone" required defaultValue={settings.timeZone} placeholder="Asia/Tokyo" /></Field>
    </div>
  </ActionForm>;
}

export function AddAccount({ today }: { today: string }) {
  return <FormModal className="button primary" title="New account" trigger={<><Plus size={16} /> Account</>}>
    {(close) => <ActionForm operation="account" label="Add account" onSuccess={close}>
      <Field label="Account name"><input name="name" required /></Field>
      <Field label="Account type"><CustomSelect name="type" ariaLabel="Account type" defaultValue="checking"
        options={Object.entries(accountTypeLabels).map(([value, label]) => ({ value, label }))} /></Field>
      <Field label="Budget scope"><CustomSelect name="scope" ariaLabel="Budget scope" defaultValue="on"
        options={[{ value: "on", label: "On budget" }, { value: "off", label: "Off budget" }]} /></Field>
      <Field label="Opening balance (optional)" hint="Enter a negative amount for money owed."><input name="openingAmount" inputMode="decimal" /></Field>
      <Field label="Opening balance date"><input name="openingDate" type="date" defaultValue={today} /></Field>
    </ActionForm>}
  </FormModal>;
}

type Option = { id: string; name: string };
export function PayeeRuleForm({ payees, categories, rule }: { payees: Option[]; categories: Option[]; rule?: { payeeId: string; categoryId: string } }) {
  return <ActionForm operation="payee-rule" label={rule ? "Update rule" : "Save rule"} className="form-stack panel-body">
    <div className="form-grid">
      <Field label="Payee"><CustomSelect name="payeeId" ariaLabel="Payee" defaultValue={rule?.payeeId ?? ""}
        options={[{ value: "", label: "Choose a payee" }, ...payees.map(({ id, name }) => ({ value: id, label: name }))]} /></Field>
      <Field label="Assign category"><CustomSelect name="categoryId" ariaLabel="Assign category" defaultValue={rule?.categoryId ?? ""}
        options={[{ value: "", label: "Remove rule" }, ...categories.map(({ id, name }) => ({ value: id, label: name }))]} /></Field>
    </div>
  </ActionForm>;
}
