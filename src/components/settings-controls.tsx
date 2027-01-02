"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import type { accounts, cycleSettings } from "@/db/schema";
import type { HolidayCountry } from "@/domain/cycleEngine";
import { canBackUp } from "@/domain/backupAccount";
import { dateFormats, formatDate } from "@/domain/dateFormat";
import { fill } from "@/i18n";
import { useLocale } from "@/i18n/client";
import { ActionForm, Field, FormModal } from "./forms";
import { CustomSelect } from "./custom-select";
import { DateField } from "./date-field";
import { HelpTip } from "./help-tip";

type Settings = typeof cycleSettings.$inferSelect;
const accountTypeKeys = {
  cash: "accountCash", checking: "accountChecking", e_wallet: "accountEWallet", credit_card: "accountCreditCard",
  savings: "accountSavings", investment: "accountInvestment", other: "accountOther",
} as const;

const currencyPresets = {
  JPY: { label: "currencyJPY", symbol: "¥", decimals: 0 },
  IDR: { label: "currencyIDR", symbol: "Rp", decimals: 0 },
  USD: { label: "currencyUSD", symbol: "$", decimals: 2 },
  EUR: { label: "currencyEUR", symbol: "€", decimals: 2 },
} as const;
type CurrencyPreset = keyof typeof currencyPresets;

export function CycleSettingsFields({ settings, scaleLocked }: { settings: Settings; scaleLocked: boolean }) {
  const { locale, t } = useLocale();
  const [holidayCountry, setHolidayCountry] = useState(settings.holidayCountry);
  const [symbol, setSymbol] = useState(settings.currencySymbol);
  const [decimals, setDecimals] = useState(settings.currencyDecimals);
  const [preset, setPreset] = useState(Object.entries(currencyPresets).find(([, value]) =>
    value.symbol === settings.currencySymbol && value.decimals === settings.currencyDecimals)?.[0] ?? "custom");
  const hasSavedCalendar = holidayCountry === settings.holidayCountry && settings.publicHolidays.length > 0;
  const calendarYears = hasSavedCalendar
    ? `${settings.publicHolidays[0].slice(0, 4)}–${settings.publicHolidays.at(-1)!.slice(0, 4)}` : null;
  return <ActionForm operation="settings" className="form-stack panel-body" label={t.settings.saveSettings}>
    <div className="form-grid">
      <Field label={t.settings.paydayOfMonth} hint={t.settings.paydayHint}><input name="paydayDay" type="number" min={1} max={31} required defaultValue={settings.paydayDay} /></Field>
      <Field label={t.settings.weekendPayday} help={<HelpTip topic="weekendHoliday" />}><CustomSelect name="weekendRule" ariaLabel={t.settings.weekendPayday} defaultValue={settings.weekendRule}
        options={[
          { value: "exact", label: t.settings.keepExact },
          { value: "previous_friday", label: t.settings.prevFriday },
          { value: "next_monday", label: t.settings.nextMonday },
        ]} /></Field>
      <Field label={t.settings.holidayPayday} help={<HelpTip topic="weekendHoliday" />}><CustomSelect name="holidayRule" ariaLabel={t.settings.holidayPayday} defaultValue={settings.holidayRule}
        options={[
          { value: "exact", label: t.settings.keepScheduled },
          { value: "previous_business_day", label: t.settings.prevBusiness },
          { value: "next_business_day", label: t.settings.nextBusiness },
        ]} /></Field>
      <Field label={t.settings.holidayCalendar} hint={calendarYears ? `${calendarYears}` : undefined}>
        <CustomSelect name="holidayCountry" ariaLabel={t.settings.holidayCalendar} value={holidayCountry}
          options={[
            { value: "manual", label: t.settings.customOnly },
            { value: "JP", label: t.settings.japan },
            { value: "ID", label: t.settings.indonesia },
          ]}
          onChange={(next) => setHolidayCountry(next as HolidayCountry)} />
      </Field>
      {holidayCountry === "JP" && hasSavedCalendar && <label className="checkbox-label">
        <input type="checkbox" name="refreshHolidays" /> {t.settings.refreshJapan}
      </label>}
      {holidayCountry === "ID" && <p className="muted">{locale === "id"
        ? "Kalender Indonesia mencakup hari libur nasional 2026–2027. Tambahkan cuti bersama di kolom libur kustom."
        : "The Indonesia calendar covers 2026–2027 national holidays. Add any cuti bersama your employer observes below."}</p>}
      <Field label={t.settings.customHolidays} hint={t.settings.customHolidaysHint}>
        <textarea name="holidays" rows={3} defaultValue={settings.holidays.join("\n")} placeholder="2026-12-25" maxLength={12000} />
      </Field>
      <Field label={t.settings.applyPaydayTo} hint={t.settings.applyPaydayHint}>
        <CustomSelect name="cycleScope" ariaLabel={t.settings.applyPaydayTo} defaultValue={settings.settingsReviewed ? "transition" : "all"}
          options={[
            { value: "transition", label: t.settings.transitionScope },
            { value: "all", label: t.settings.allScope },
          ]} />
      </Field>
      <Field label={t.settings.currencyPreset}>
        <CustomSelect ariaLabel={t.settings.currencyPreset} value={preset}
          options={[
            ...Object.entries(currencyPresets).map(([code, value]) => ({
              value: code,
              label: `${code} · ${t.ui[value.label]}`,
              disabled: scaleLocked && value.decimals !== decimals,
            })),
            { value: "custom", label: t.ui.currencyCustom },
          ]}
          onChange={(code) => {
            setPreset(code);
            if (code === "custom") return;
            const currency = currencyPresets[code as CurrencyPreset];
            setSymbol(currency.symbol);
            if (!scaleLocked) setDecimals(currency.decimals);
          }} />
      </Field>
      <Field label={t.settings.currencySymbol}><input name="currencySymbol" maxLength={8} required value={symbol}
        onChange={(event) => { setSymbol(event.target.value); setPreset("custom"); }} /></Field>
      <Field label={t.settings.decimalPlaces} help={<HelpTip topic="currencyDecimals" />}>
        <CustomSelect name={scaleLocked ? undefined : "currencyDecimals"} ariaLabel={t.settings.decimalPlaces}
          value={String(decimals)} disabled={scaleLocked}
          options={[
            { value: "0", label: "0" },
            { value: "1", label: "1" },
            { value: "2", label: "2" },
          ]}
          onChange={(next) => { setDecimals(Number(next)); setPreset("custom"); }} />
        {scaleLocked && <input type="hidden" name="currencyDecimals" value={decimals} />}
      </Field>
      <Field label={t.settings.timeZone}><input name="timeZone" required defaultValue={settings.timeZone} placeholder="Asia/Tokyo" /></Field>
      <Field label={t.settings.dateFormat}><CustomSelect name="dateFormat" ariaLabel={t.settings.dateFormat} defaultValue={settings.dateFormat}
        options={dateFormats.map((value) => ({
          value,
          label: value === "locale" ? `${t.settings.dateFormatLocale} · ${formatDate("2026-12-08", value, { locale })}` : `${value} · ${formatDate("2026-12-08", value)}`,
        }))} /></Field>
    </div>
  </ActionForm>;
}

export function AddAccount({ today }: { today: string }) {
  const { t } = useLocale();
  return <FormModal className="button primary" title={t.settings.newAccountTitle} trigger={<><Plus size={16} /> {t.settings.newAccountBtn}</>}>
    {(close) => <ActionForm operation="account" label={t.settings.addAccountBtn} onSuccess={close}>
      <Field label={t.settings.accountName}><input name="name" required /></Field>
      <Field label={t.settings.accountType}><CustomSelect name="type" ariaLabel={t.settings.accountType} defaultValue="checking"
        options={Object.entries(accountTypeKeys).map(([value, key]) => ({ value, label: t.ui[key] }))} /></Field>
      <Field label={t.settings.budgetScope}><CustomSelect name="scope" ariaLabel={t.settings.budgetScope} defaultValue="on"
        options={[{ value: "on", label: t.settings.onBudget }, { value: "off", label: t.settings.offBudget }]} /></Field>
      <Field label={t.settings.openingAmount}><input name="openingAmount" inputMode="decimal" /></Field>
      <Field label={t.settings.openingDate}><DateField name="openingDate" defaultValue={today} /></Field>
    </ActionForm>}
  </FormModal>;
}

export function EditAccount({ account, accountList, scopeLocked }: {
  account: Pick<typeof accounts.$inferSelect, "id" | "name" | "type" | "onBudget" | "closed" | "backupAccountId">;
  accountList: Pick<typeof accounts.$inferSelect, "id" | "name" | "type" | "onBudget" | "closed">[]; scopeLocked: boolean;
}) {
  const { t } = useLocale();
  const backups = accountList.filter((other) => canBackUp(other, account));
  return <FormModal className="button secondary" title={t.settings.editAccount} trigger={t.common.edit} aria-label={`${t.common.edit} ${account.name}`}>
    {(close) => <div className="form-stack">
      <ActionForm operation="account-update" label={t.settings.saveAccount} onSuccess={close}>
        <input type="hidden" name="id" value={account.id} />
        <Field label={t.settings.accountName}><input name="name" required defaultValue={account.name} /></Field>
        <Field label={t.settings.accountType}><CustomSelect name="type" ariaLabel={t.settings.accountType} defaultValue={account.type}
          options={Object.entries(accountTypeKeys).map(([value, key]) => ({ value, label: t.ui[key] }))} /></Field>
        <Field label={t.settings.budgetScope} hint={scopeLocked ? t.settings.scopeLocked : undefined}><CustomSelect name={scopeLocked ? undefined : "scope"}
          ariaLabel={t.settings.budgetScope} defaultValue={account.onBudget ? "on" : "off"} disabled={scopeLocked}
          options={[{ value: "on", label: t.settings.onBudget }, { value: "off", label: t.settings.offBudget }]} /></Field>
        {backups.length > 0 && !account.closed && <Field label={t.settings.backupAccount} hint={fill(t.settings.backupAccountHint, { name: account.name })}>
          <CustomSelect name="backupAccountId" ariaLabel={t.settings.backupAccount} defaultValue={account.backupAccountId ?? ""}
            options={[{ value: "", label: t.settings.backupAccountNone }, ...backups.map(({ id, name }) => ({ value: id, label: fill(t.settings.backupAccountFrom, { name }) }))]} /></Field>}
      </ActionForm>
      <hr />
      <ActionForm secondary operation={account.closed ? "account-reopen" : "account-close"} onSuccess={close}
        label={account.closed ? t.settings.reopenAccount : t.settings.closeAccount}>
        <input type="hidden" name="id" value={account.id} />
        <p className="muted">{account.closed ? t.settings.reopenAccountNote : t.settings.closeAccountNote}</p>
      </ActionForm>
      <hr />
      <ActionForm danger operation="account-delete" label={t.settings.deleteAccount} onSuccess={close}>
        <input type="hidden" name="id" value={account.id} />
        <p className="muted">{t.settings.deleteAccountNote}</p>
      </ActionForm>
    </div>}
  </FormModal>;
}

type Option = { id: string; name: string };
export function PayeeRuleForm({ payees, categories, rules }: { payees: Option[]; categories: Option[]; rules: { payeeId: string; categoryId: string }[] }) {
  const { t } = useLocale();
  const [payeeId, setPayeeId] = useState("");
  const [chosen, setChosen] = useState<string>();
  const rule = rules.find((entry) => entry.payeeId === payeeId);
  const categoryId = chosen ?? rule?.categoryId ?? "";
  return <ActionForm operation="payee-rule" label={!rule ? t.settings.saveRule : categoryId ? t.settings.updateRule : t.settings.removeRule} className="form-stack panel-body">
    <div className="form-grid">
      <Field label={t.common.payee}><CustomSelect name="payeeId" ariaLabel={t.common.payee} value={payeeId}
        onChange={(next) => { setPayeeId(next); setChosen(undefined); }}
        options={[{ value: "", label: t.settings.choosePayee }, ...payees.map(({ id, name }) => ({ value: id, label: name }))]} /></Field>
      <Field label={t.settings.assignCategory}><CustomSelect name="categoryId" ariaLabel={t.settings.assignCategory} value={categoryId} onChange={setChosen}
        options={[{ value: "", label: rule ? t.settings.removeRule : t.budget.chooseCategory }, ...categories.map(({ id, name }) => ({ value: id, label: name }))]} /></Field>
    </div>
  </ActionForm>;
}
