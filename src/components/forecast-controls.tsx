"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import type { plannedCashEntries, recurringCashEntries } from "@/db/schema";
import { formatMoney } from "@/domain/money";
import { ActionForm, Field, FormModal } from "./forms";
import type { AccountPickerGroup } from "@/db/accountSidebar";
import { accountSelectGroups, CustomSelect } from "./custom-select";

type Plan = typeof plannedCashEntries.$inferSelect;
type Schedule = typeof recurringCashEntries.$inferSelect;
type Category = { id: string; name: string; isIncome: boolean };
const repeatLabels = { weekly: "Weekly", monthly: "Monthly", payday: "Each payday" } as const;

export function ForecastAccountPicker({ accountGroups, selected }: { accountGroups: AccountPickerGroup[]; selected: string }) {
  const router = useRouter();
  return <Field label="Account"><CustomSelect ariaLabel="Account" value={selected}
    groups={accountSelectGroups(accountGroups)}
    onChange={(next) => router.push(`/forecast?account=${encodeURIComponent(next)}`)} /></Field>;
}

function CashPlanFields({ plan, accountId, today, decimals, categories, recurring }: {
  plan?: Pick<Plan, "id" | "title" | "dueDate" | "amount" | "categoryId">; accountId: string; today: string; decimals: number; categories: Category[];
  recurring?: { interval?: Schedule["interval"]; endDate?: string | null };
}) {
  const [kind, setKind] = useState(plan && plan.amount > 0 ? "income" : "payment");
  return <>
    <input type="hidden" name="accountId" value={accountId} />
    {plan && <input type="hidden" name="id" value={plan.id} />}
    <Field label="Name"><input name="title" required maxLength={100} defaultValue={plan?.title} placeholder="Rent, salary, or another payment" /></Field>
    <div className="form-grid">
      <Field label="Type"><CustomSelect name="kind" ariaLabel="Type" value={kind}
        options={[{ value: "payment", label: "Payment" }, { value: "income", label: "Income" }]}
        onChange={setKind} /></Field>
      <Field label={recurring ? "Start date" : "Due date"}><input name={recurring ? "startDate" : "dueDate"} type="date" defaultValue={plan?.dueDate ?? today} required /></Field>
      <Field label="Amount"><input name="amount" inputMode="decimal" required defaultValue={plan && formatMoney(Math.abs(plan.amount), "", decimals, false)} /></Field>
      <Field label="Category"><CustomSelect key={kind} name="categoryId" ariaLabel="Category" defaultValue={plan?.categoryId ?? ""}
        options={[
          { value: "", label: "Uncategorized" },
          ...categories.filter(({ isIncome }) => isIncome === (kind === "income")).map(({ id, name }) => ({ value: id, label: name })),
        ]} /></Field>
      {recurring && <>
        <Field label="Repeat"><CustomSelect name="interval" ariaLabel="Repeat" defaultValue={recurring.interval ?? "monthly"}
          options={Object.entries(repeatLabels).map(([key, label]) => ({ value: key, label }))} /></Field>
        <Field label="End date" hint="Optional"><input name="endDate" type="date" defaultValue={recurring.endDate ?? ""} /></Field>
      </>}
    </div>
  </>;
}

export function RecurringCashControl({ schedule, ...props }: { schedule?: Schedule; accountId: string; today: string; decimals: number; categories: Category[] }) {
  return <FormModal className="button secondary" title={schedule ? `Edit ${schedule.title}` : "Set up recurring payment or income"}
    trigger={schedule ? "Edit" : <><Plus size={16} /> Recurring schedule</>}>
    {(close) => <div className="form-stack">
      <ActionForm operation="recurring-cash" label="Save schedule" onSuccess={close}>
        <CashPlanFields {...props} plan={schedule && { ...schedule, dueDate: schedule.startDate }} recurring={schedule ?? {}} />
      </ActionForm>
      {schedule && <ActionForm operation="recurring-toggle" label={schedule.active ? "Pause schedule" : "Resume schedule"} onSuccess={close}>
        <input type="hidden" name="id" value={schedule.id} /><input type="hidden" name="active" value={String(!schedule.active)} />
      </ActionForm>}
    </div>}
  </FormModal>;
}

export function ResolveRecurringCash({ occurrence, today }: { occurrence: { scheduleId: string; dueDate: string; title: string }; today: string }) {
  const keys = <><input type="hidden" name="id" value={occurrence.scheduleId} /><input type="hidden" name="dueDate" value={occurrence.dueDate} /></>;
  return <FormModal className="button secondary" title={occurrence.title} trigger="Record or skip">
    {(close) => <div className="form-stack">
      <ActionForm operation="recurring-resolve" label="Record in ledger" onSuccess={close}>
        {keys}<Field label="Transaction date"><input name="date" type="date" defaultValue={occurrence.dueDate > today ? occurrence.dueDate : today} required /></Field>
      </ActionForm>
      <ActionForm operation="recurring-resolve" label="Skip this occurrence" onSuccess={close}>
        {keys}<input type="hidden" name="skip" value="true" /><p className="muted">Skip an item you already entered in the ledger or that will not happen.</p>
      </ActionForm>
    </div>}
  </FormModal>;
}

export function CashPlanControl(props: { plan?: Plan; accountId: string; today: string; decimals: number; categories: Category[] }) {
  const title = props.plan ? "Edit planned item" : "Schedule payment or income";
  return <FormModal className={`button ${props.plan ? "secondary" : "primary"}`} title={title}
    aria-label={props.plan ? `Edit ${props.plan.title}` : title} trigger={props.plan ? "Edit" : <><Plus size={16} /> Schedule</>}>
    {(close) => <div className="form-stack">
      <ActionForm operation="cash-plan" label="Save plan" onSuccess={close}><CashPlanFields {...props} /></ActionForm>
      {props.plan && <ActionForm operation="cash-plan-remove" embedded onSuccess={close}>
        <input name="id" type="hidden" value={props.plan.id} />
        <div className="form-footer"><button className="button secondary" type="submit">Remove plan</button></div>
      </ActionForm>}
    </div>}
  </FormModal>;
}

export function RecordCashPlan({ plan, today, money }: { plan: Plan; today: string; money: string }) {
  return <FormModal className="button secondary" title="Record in ledger" aria-label={`Record ${plan.title}`} trigger="Record">
    {(close) => <ActionForm operation="cash-plan-record" label="Record in ledger" onSuccess={close}>
      <input type="hidden" name="id" value={plan.id} />
      <p><strong>{plan.title}</strong> <span className="number muted">{money}</span></p>
      <Field label="Transaction date"><input name="date" type="date" defaultValue={today} required /></Field>
    </ActionForm>}
  </FormModal>;
}
