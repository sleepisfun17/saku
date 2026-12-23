"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import type { plannedCashEntries, recurringCashEntries } from "@/db/schema";
import { shiftDate } from "@/domain/cycleEngine";
import { formatMoney, formatMoneyInput } from "@/domain/money";
import { DateField } from "./date-field";
import { useLocale } from "@/i18n/client";
import { ActionForm, Field, FormModal } from "./forms";
import { dayLabel } from "./page";
import type { AccountPickerGroup } from "@/db/accountSidebar";
import { accountSelectGroups, CustomSelect } from "./custom-select";

type Plan = typeof plannedCashEntries.$inferSelect;
type Schedule = typeof recurringCashEntries.$inferSelect;
type Category = { id: string; name: string; isIncome: boolean };
export type LinkableTransaction = { id: string; date: string; amount: number; label: string };

export function ForecastAccountPicker({ accountGroups, selected }: { accountGroups: AccountPickerGroup[]; selected: string }) {
  const router = useRouter();
  const { t } = useLocale();
  return (
    <Field label={t.common.account}>
      <CustomSelect
        ariaLabel={t.common.account}
        value={selected}
        groups={accountSelectGroups(accountGroups)}
        onChange={(next) => router.push(`/forecast?account=${encodeURIComponent(next)}`)}
      />
    </Field>
  );
}

function CashPlanFields({ plan, accountId, today, symbol, decimals, categories, recurring }: {
  plan?: Pick<Plan, "id" | "title" | "dueDate" | "dueDateEnd" | "amount" | "categoryId">;
  accountId: string;
  today: string;
  symbol: string;
  decimals: number;
  categories: Category[];
  recurring?: { interval?: Schedule["interval"]; endDate?: string | null; windowDays?: number; businessDayRule?: Schedule["businessDayRule"] };
}) {
  const { locale, t, dateFormat } = useLocale();
  const [kind, setKind] = useState(plan && plan.amount > 0 ? "income" : "payment");
  const [interval, setInterval] = useState<string>(recurring?.interval ?? "monthly");
  const [startDate, setStartDate] = useState(plan?.dueDate ?? today);
  const [windowDays, setWindowDays] = useState(String(recurring?.windowDays ?? 0));
  const repeatLabels = { weekly: t.forecast.weekly, monthly: t.forecast.monthly, yearly: t.forecast.yearly, payday: t.forecast.payday } as const;

  const parsedWindowDays = Number(windowDays);
  const windowPreviewText =
    recurring &&
    Number.isInteger(parsedWindowDays) &&
    parsedWindowDays > 0 &&
    parsedWindowDays <= 28 &&
    /^\d{4}-\d{2}-\d{2}$/.test(startDate)
      ? `${t.forecast.windowPreview}: ${dayLabel(startDate, false, locale, dateFormat)} – ${dayLabel(shiftDate(startDate, parsedWindowDays), false, locale, dateFormat)}`
      : t.forecast.windowDaysHint;

  return (
    <>
      <input type="hidden" name="accountId" value={accountId} />
      {plan && <input type="hidden" name="id" value={plan.id} />}
      <Field label={t.forecast.nameLabel}>
        <input name="title" required maxLength={100} defaultValue={plan?.title} placeholder={t.forecast.namePlaceholder} />
      </Field>
      <div className="form-grid">
        <Field label={t.forecast.typeLabel}>
          <CustomSelect
            name="kind"
            ariaLabel={t.forecast.typeLabel}
            value={kind}
            options={[
              { value: "payment", label: t.forecast.paymentOption },
              { value: "income", label: t.forecast.incomeOption },
            ]}
            onChange={setKind}
          />
        </Field>
        <Field label={recurring ? t.forecast.startDateLabel : t.forecast.dueDateLabel}>
          <DateField
            name={recurring ? "startDate" : "dueDate"}
            value={startDate}
            onChange={setStartDate}
            required
          />
        </Field>
        {!recurring && (
          <Field label={t.forecast.dueDateEndLabel} hint={t.forecast.dueDateEndHint}>
            <DateField name="dueDateEnd" defaultValue={plan?.dueDateEnd ?? ""} />
          </Field>
        )}
        <Field label={t.common.amount}>
          <input
            name="amount"
            inputMode="decimal"
            required
            defaultValue={plan && formatMoneyInput(Math.abs(plan.amount), symbol, decimals)}
          />
        </Field>
        <Field label={t.common.category}>
          <CustomSelect
            key={kind}
            name="categoryId"
            ariaLabel={t.common.category}
            defaultValue={plan?.categoryId ?? ""}
            options={[
              { value: "", label: t.common.uncategorized },
              ...categories
                .filter(({ isIncome }) => isIncome === (kind === "income"))
                .map(({ id, name }) => ({ value: id, label: name })),
            ]}
          />
        </Field>
        {recurring && (
          <>
            <Field label={t.forecast.repeatLabel}>
              <CustomSelect
                name="interval"
                ariaLabel={t.forecast.repeatLabel}
                value={interval}
                options={Object.entries(repeatLabels).map(([key, label]) => ({ value: key, label }))}
                onChange={setInterval}
              />
            </Field>
            {(interval === "monthly" || interval === "yearly") && (
              <Field label={t.forecast.businessDayRuleLabel} hint={t.forecast.businessDayRuleHint}>
                <CustomSelect
                  name="businessDayRule"
                  ariaLabel={t.forecast.businessDayRuleLabel}
                  defaultValue={recurring.businessDayRule ?? "exact"}
                  options={[
                    { value: "exact", label: t.forecast.ruleExact },
                    { value: "next_business_day", label: t.forecast.ruleNextBusiness },
                    { value: "previous_business_day", label: t.forecast.rulePrevBusiness },
                  ]}
                />
              </Field>
            )}
            <Field label={t.forecast.windowDaysLabel} hint={windowPreviewText}>
              <input
                name="windowDays"
                type="number"
                min={0}
                max={28}
                value={windowDays}
                onChange={(event) => setWindowDays(event.target.value)}
              />
            </Field>
            <Field label={t.forecast.stopRepeatingLabel} hint={t.forecast.stopRepeatingHint}>
              <DateField name="endDate" defaultValue={recurring.endDate ?? ""} />
            </Field>
          </>
        )}
      </div>
    </>
  );
}

export function RecurringCashControl({ schedule, ...props }: { schedule?: Schedule; accountId: string; today: string; symbol: string; decimals: number; categories: Category[] }) {
  const { t } = useLocale();
  return (
    <FormModal
      className="button secondary"
      title={schedule ? `${t.forecast.editScheduleTitle} ${schedule.title}` : t.forecast.newScheduleTitle}
      trigger={schedule ? t.common.edit : <><Plus size={16} /> {t.forecast.recurringBtn}</>}
    >
      {(close) => (
        <div className="form-stack">
          <ActionForm operation="recurring-cash" label={t.forecast.saveSchedule} onSuccess={close}>
            <CashPlanFields
              {...props}
              plan={schedule && { ...schedule, dueDate: schedule.startDate, dueDateEnd: null }}
              recurring={schedule ?? {}}
            />
          </ActionForm>
          {schedule && (
            <ActionForm
              operation="recurring-toggle"
              label={schedule.active ? t.forecast.pauseSchedule : t.forecast.resumeSchedule}
              onSuccess={close}
            >
              <input type="hidden" name="id" value={schedule.id} />
              <input type="hidden" name="active" value={String(!schedule.active)} />
            </ActionForm>
          )}
          {schedule && <>
            <hr />
            <ActionForm operation="recurring-delete" label={t.forecast.deleteSchedule} onSuccess={close}>
              <input type="hidden" name="id" value={schedule.id} />
              <p className="muted">{t.forecast.deleteScheduleNote}</p>
            </ActionForm>
          </>}
        </div>
      )}
    </FormModal>
  );
}

function LinkExistingSection({
  transactions,
  symbol,
  decimals,
}: {
  transactions: LinkableTransaction[];
  symbol: string;
  decimals: number;
}) {
  const { t, formatDate } = useLocale();
  if (!transactions.length) {
    return <p className="muted">{t.forecast.noLinkableTx}</p>;
  }
  return (
    <Field label={t.forecast.selectExistingTx}>
      <CustomSelect
        name="existingTransactionId"
        ariaLabel={t.forecast.selectExistingTx}
        defaultValue={transactions[0]?.id ?? ""}
        options={transactions.map((tx) => ({
          value: tx.id,
          label: `${formatDate(tx.date)} · ${tx.label} (${formatMoney(tx.amount, symbol, decimals)})`,
        }))}
      />
    </Field>
  );
}

function ResolveRecurringBody({
  occurrence,
  decimals,
  symbol,
  today,
  linkableTransactions,
  close,
}: {
  occurrence: { scheduleId: string; dueDate: string; dueDateEnd?: string | null; title: string; amount: number };
  decimals: number;
  symbol: string;
  today: string;
  linkableTransactions: LinkableTransaction[];
  close: () => void;
}) {
  const { t } = useLocale();
  const [mode, setMode] = useState<"new" | "link">("new");
  const keys = (
    <>
      <input type="hidden" name="id" value={occurrence.scheduleId} />
      <input type="hidden" name="dueDate" value={occurrence.dueDate} />
    </>
  );
  return (
    <div className="form-stack">
      <div className="segmented-control" role="group" aria-label={t.forecast.recordTitle}>
        <button type="button" className={mode === "new" ? "active" : ""} onClick={() => setMode("new")}>
          {t.forecast.createNewTab}
        </button>
        <button type="button" className={mode === "link" ? "active" : ""} onClick={() => setMode("link")}>
          {t.forecast.linkExistingTab}
        </button>
      </div>
      {mode === "new" ? (
        <ActionForm operation="recurring-resolve" label={t.forecast.recordLedgerBtn} onSuccess={close}>
          {keys}
          <div className="form-grid">
            <Field label={t.forecast.txDateLabel}>
              <DateField name="date" defaultValue={occurrence.dueDate > today ? occurrence.dueDate : today} required />
            </Field>
            <Field label={t.forecast.actualAmountLabel} hint={t.forecast.actualAmountHint}>
              <input name="amount" inputMode="decimal" defaultValue={formatMoneyInput(Math.abs(occurrence.amount), symbol, decimals)} required />
            </Field>
          </div>
        </ActionForm>
      ) : (
        <ActionForm
          operation="recurring-resolve"
          label={t.forecast.linkAsPaidBtn}
          onSuccess={close}
          embedded={!linkableTransactions.length}
        >
          {keys}
          <LinkExistingSection transactions={linkableTransactions} symbol={symbol} decimals={decimals} />
        </ActionForm>
      )}
      <ActionForm operation="recurring-resolve" label={t.forecast.skipOccurrenceBtn} onSuccess={close}>
        {keys}
        <input type="hidden" name="skip" value="true" />
        <p className="muted">{t.forecast.skipHint}</p>
      </ActionForm>
    </div>
  );
}

export function ResolveRecurringCash({ occurrence, decimals, symbol, today, linkableTransactions }: {
  occurrence: { scheduleId: string; dueDate: string; dueDateEnd?: string | null; title: string; amount: number };
  decimals: number;
  symbol: string;
  today: string;
  linkableTransactions: LinkableTransaction[];
}) {
  const { t } = useLocale();
  return (
    <FormModal className="button secondary" title={occurrence.title} trigger={t.forecast.recordOrSkipBtn}>
      {(close) => (
        <ResolveRecurringBody
          occurrence={occurrence}
          decimals={decimals}
          symbol={symbol}
          today={today}
          linkableTransactions={linkableTransactions}
          close={close}
        />
      )}
    </FormModal>
  );
}

export function CashPlanControl(props: { plan?: Plan; accountId: string; today: string; symbol: string; decimals: number; categories: Category[] }) {
  const { t } = useLocale();
  const title = props.plan ? t.forecast.editPlannedTitle : t.forecast.newPlannedTitle;
  return (
    <FormModal
      className={`button ${props.plan ? "secondary" : "primary"}`}
      title={title}
      aria-label={props.plan ? `${t.common.edit} ${props.plan.title}` : title}
      trigger={props.plan ? t.common.edit : <><Plus size={16} /> {t.forecast.scheduleBtn}</>}
    >
      {(close) => (
        <div className="form-stack">
          <ActionForm operation="cash-plan" label={t.forecast.savePlan} onSuccess={close}>
            <CashPlanFields {...props} />
          </ActionForm>
          {props.plan && (
            <ActionForm operation="cash-plan-remove" embedded onSuccess={close}>
              <input name="id" type="hidden" value={props.plan.id} />
              <div className="form-footer">
                <button className="button secondary" type="submit">
                  {t.forecast.removePlan}
                </button>
              </div>
            </ActionForm>
          )}
        </div>
      )}
    </FormModal>
  );
}

function RecordPlanBody({
  plan,
  decimals,
  symbol,
  today,
  money,
  linkableTransactions,
  close,
}: {
  plan: Plan;
  decimals: number;
  symbol: string;
  today: string;
  money: string;
  linkableTransactions: LinkableTransaction[];
  close: () => void;
}) {
  const { t } = useLocale();
  const [mode, setMode] = useState<"new" | "link">("new");
  return (
    <div className="form-stack">
      <p>
        <strong>{plan.title}</strong> <span className="number muted">{money}</span>
      </p>
      <div className="segmented-control" role="group" aria-label={t.forecast.recordTitle}>
        <button type="button" className={mode === "new" ? "active" : ""} onClick={() => setMode("new")}>
          {t.forecast.createNewTab}
        </button>
        <button type="button" className={mode === "link" ? "active" : ""} onClick={() => setMode("link")}>
          {t.forecast.linkExistingTab}
        </button>
      </div>
      {mode === "new" ? (
        <ActionForm operation="cash-plan-record" label={t.forecast.recordLedgerBtn} onSuccess={close}>
          <input type="hidden" name="id" value={plan.id} />
          <div className="form-grid">
            <Field label={t.forecast.txDateLabel}>
              <DateField name="date" defaultValue={today} required />
            </Field>
            <Field label={t.forecast.actualAmountLabel} hint={t.forecast.actualAmountHint}>
              <input name="amount" inputMode="decimal" defaultValue={formatMoneyInput(Math.abs(plan.amount), symbol, decimals)} required />
            </Field>
          </div>
        </ActionForm>
      ) : (
        <ActionForm
          operation="cash-plan-record"
          label={t.forecast.linkAsPaidBtn}
          onSuccess={close}
          embedded={!linkableTransactions.length}
        >
          <input type="hidden" name="id" value={plan.id} />
          <LinkExistingSection transactions={linkableTransactions} symbol={symbol} decimals={decimals} />
        </ActionForm>
      )}
    </div>
  );
}

export function RecordCashPlan({ plan, decimals, symbol, today, money, linkableTransactions }: {
  plan: Plan;
  decimals: number;
  symbol: string;
  today: string;
  money: string;
  linkableTransactions: LinkableTransaction[];
}) {
  const { t } = useLocale();
  return (
    <FormModal className="button secondary" title={t.forecast.recordTitle} aria-label={`${t.forecast.recordBtn} ${plan.title}`} trigger={t.forecast.recordBtn}>
      {(close) => (
        <RecordPlanBody
          plan={plan}
          decimals={decimals}
          symbol={symbol}
          today={today}
          money={money}
          linkableTransactions={linkableTransactions}
          close={close}
        />
      )}
    </FormModal>
  );
}
