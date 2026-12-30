"use client";

import { useId, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { m } from "motion/react";
import { SPRING_CONTROL } from "./motion";
import type { Schedule } from "@/db/recurrence";
import type { plannedCashEntries } from "@/db/schema";
import { shiftDate } from "@/domain/cycleEngine";
import { formatMoney, formatMoneyInput } from "@/domain/money";
import { isMonthlyInterval, type MonthAmounts } from "@/domain/monthAmounts";
import { DateField } from "./date-field";
import { useLocale } from "@/i18n/client";
import { ActionForm, Field, FormModal } from "./forms";
import { MonthAmountFields } from "./month-amounts";
import { dayLabel } from "./page";
import type { AccountPickerGroup } from "@/db/accountSidebar";
import type { LinkableTransaction } from "@/db/cashForecast";
import { accountSelectGroups, CustomSelect } from "./custom-select";
import { showPageProgress } from "./page-progress";

type Plan = typeof plannedCashEntries.$inferSelect;
type Category = { id: string; name: string; isIncome: boolean };
/** On a page without a chosen account, `accountGroups` lets a new item pick one. */
type ControlProps = {
  accountId: string; accountGroups?: AccountPickerGroup[]; today: string; symbol: string; decimals: number; categories: Category[];
  className?: string; trigger?: ReactNode;
};

export function ForecastAccountPicker({ accountGroups, selected }: { accountGroups: AccountPickerGroup[]; selected: string }) {
  const router = useRouter();
  const { t } = useLocale();
  return (
    <Field label={t.common.account}>
      <CustomSelect
        ariaLabel={t.common.account}
        value={selected}
        groups={accountSelectGroups(accountGroups)}
        onChange={(next) => {
          const href = `/forecast?account=${encodeURIComponent(next)}`;
          showPageProgress(href);
          router.push(href);
        }}
      />
    </Field>
  );
}

function CashPlanFields({ plan, accountId, accountGroups, today, symbol, decimals, categories, recurring }: {
  plan?: Pick<Plan, "id" | "title" | "dueDate" | "dueDateEnd" | "amount" | "categoryId">;
  accountId: string;
  accountGroups?: AccountPickerGroup[];
  today: string;
  symbol: string;
  decimals: number;
  categories: Category[];
  recurring?: { interval?: Schedule["interval"]; endDate?: string | null; windowDays?: number; businessDayRule?: Schedule["businessDayRule"]; monthAmounts?: MonthAmounts };
}) {
  const { locale, t, dateFormat } = useLocale();
  const [kind, setKind] = useState(plan && plan.amount > 0 ? "income" : "payment");
  const [interval, setInterval] = useState<string>(recurring?.interval ?? "monthly");
  const [startDate, setStartDate] = useState(plan?.dueDate ?? today);
  const [windowDays, setWindowDays] = useState(String(recurring?.windowDays ?? 0));
  const [amount, setAmount] = useState(plan ? formatMoneyInput(Math.abs(plan.amount), symbol, decimals) : "");
  const [categoryId, setCategoryId] = useState(plan?.categoryId ?? "");
  const [byMonth, setByMonth] = useState(Object.keys(recurring?.monthAmounts ?? {}).length > 0);
  const showMonths = Boolean(recurring) && byMonth && isMonthlyInterval(interval);
  const repeatLabels = { weekly: t.forecast.weekly, monthly: t.forecast.monthly, bimonthly: t.forecast.bimonthly, yearly: t.forecast.yearly, payday: t.forecast.payday } as const;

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
      {(plan || !accountGroups) && <input type="hidden" name="accountId" value={accountId} />}
      {plan && <input type="hidden" name="id" value={plan.id} />}
      <Field label={t.forecast.nameLabel}>
        <input name="title" required maxLength={100} defaultValue={plan?.title} placeholder={t.forecast.namePlaceholder} />
      </Field>
      {!plan && accountGroups && (
        <Field label={t.common.account}>
          <CustomSelect name="accountId" ariaLabel={t.common.account} defaultValue={accountId} groups={accountSelectGroups(accountGroups)} />
        </Field>
      )}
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
            onChange={(next) => { setKind(next); setCategoryId(""); }}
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
        <Field label={showMonths ? t.forecast.usualAmountLabel : t.common.amount} hint={showMonths ? t.forecast.usualAmountHint : undefined}>
          <input
            name="amount"
            inputMode="decimal"
            required
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </Field>
        <Field label={t.common.category}>
          <CustomSelect
            name="categoryId"
            ariaLabel={t.common.category}
            value={categoryId}
            onChange={setCategoryId}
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
            {["monthly", "bimonthly", "yearly"].includes(interval) && (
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
      {recurring && isMonthlyInterval(interval) && (
        <label className="checkbox-label month-toggle">
          <input type="checkbox" name="byMonth" checked={byMonth} onChange={(event) => setByMonth(event.target.checked)} />
          <span>{t.forecast.byMonthLabel}<small>{t.forecast.byMonthHint}</small></span>
        </label>
      )}
      {showMonths && isMonthlyInterval(interval) && (
        <MonthAmountFields
          initial={recurring?.monthAmounts ?? {}}
          interval={interval}
          startDate={startDate}
          windowDays={Number.isInteger(parsedWindowDays) && parsedWindowDays >= 0 && parsedWindowDays <= 28 ? parsedWindowDays : 0}
          kind={kind}
          categoryId={categoryId}
          usualAmount={amount}
          today={today}
          symbol={symbol}
          decimals={decimals}
          onFilled={(average) => setAmount((current) => current || formatMoneyInput(average, symbol, decimals))}
        />
      )}
    </>
  );
}

export function RecurringCashControl({ schedule, className = "button secondary", trigger, ...props }: ControlProps & { schedule?: Schedule }) {
  const { t } = useLocale();
  return (
    <FormModal
      className={className}
      title={schedule ? `${t.forecast.editScheduleTitle} ${schedule.title}` : t.forecast.newScheduleTitle}
      aria-label={schedule && `${t.common.edit} ${schedule.title}`}
      trigger={trigger ? trigger : schedule ? t.common.edit : <><Plus size={16} /> {t.forecast.recurringBtn}</>}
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
          {schedule && <>
            <hr />
            <p className="muted">{t.forecast.deleteScheduleNote}</p>
            <div className="schedule-more">
              <ActionForm
                secondary
                operation="recurring-toggle"
                label={schedule.active ? t.forecast.pauseSchedule : t.forecast.resumeSchedule}
                onSuccess={close}
              >
                <input type="hidden" name="id" value={schedule.id} />
                <input type="hidden" name="active" value={String(!schedule.active)} />
              </ActionForm>
              <ActionForm danger operation="recurring-delete" label={t.forecast.deleteSchedule} onSuccess={close}>
                <input type="hidden" name="id" value={schedule.id} />
              </ActionForm>
            </div>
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

export function ResolveRecurringBody({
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
  const pillId = useId();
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
        <button type="button" className={mode === "new" ? "active" : ""} aria-pressed={mode === "new"} onClick={() => setMode("new")}>
          {mode === "new" && <m.span layoutId={pillId} className="segmented-pill" transition={SPRING_CONTROL} aria-hidden="true" />}
          <span>{t.forecast.createNewTab}</span>
        </button>
        <button type="button" className={mode === "link" ? "active" : ""} aria-pressed={mode === "link"} onClick={() => setMode("link")}>
          {mode === "link" && <m.span layoutId={pillId} className="segmented-pill" transition={SPRING_CONTROL} aria-hidden="true" />}
          <span>{t.forecast.linkExistingTab}</span>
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
      <hr />
      <ActionForm secondary operation="recurring-resolve" label={t.forecast.skipOccurrenceBtn} onSuccess={close}>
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

export function CashPlanControl({ className, trigger, ...props }: ControlProps & { plan?: Plan }) {
  const { t } = useLocale();
  const title = props.plan ? t.forecast.editPlannedTitle : t.forecast.newPlannedTitle;
  return (
    <FormModal
      className={className ?? `button ${props.plan ? "secondary" : "primary"}`}
      title={title}
      aria-label={props.plan ? `${t.common.edit} ${props.plan.title}` : title}
      trigger={trigger ? trigger : props.plan ? t.common.edit : <><Plus size={16} /> {t.forecast.scheduleBtn}</>}
    >
      {(close) => (
        <div className="form-stack">
          <ActionForm operation="cash-plan" label={t.forecast.savePlan} onSuccess={close}>
            <CashPlanFields {...props} />
          </ActionForm>
          {props.plan && (
            <ActionForm danger operation="cash-plan-remove" label={t.forecast.removePlan} onSuccess={close}>
              <input name="id" type="hidden" value={props.plan.id} />
            </ActionForm>
          )}
        </div>
      )}
    </FormModal>
  );
}

export function RecordPlanBody({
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
  const pillId = useId();
  const [mode, setMode] = useState<"new" | "link">("new");
  return (
    <div className="form-stack">
      <p>
        <strong>{plan.title}</strong> <span className="number muted">{money}</span>
      </p>
      <div className="segmented-control" role="group" aria-label={t.forecast.recordTitle}>
        <button type="button" className={mode === "new" ? "active" : ""} aria-pressed={mode === "new"} onClick={() => setMode("new")}>
          {mode === "new" && <m.span layoutId={pillId} className="segmented-pill" transition={SPRING_CONTROL} aria-hidden="true" />}
          <span>{t.forecast.createNewTab}</span>
        </button>
        <button type="button" className={mode === "link" ? "active" : ""} aria-pressed={mode === "link"} onClick={() => setMode("link")}>
          {mode === "link" && <m.span layoutId={pillId} className="segmented-pill" transition={SPRING_CONTROL} aria-hidden="true" />}
          <span>{t.forecast.linkExistingTab}</span>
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
