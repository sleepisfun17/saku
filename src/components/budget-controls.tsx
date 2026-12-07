"use client";

import { useLayoutEffect, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check, Plus, Settings2 } from "lucide-react";
import { ActionForm, Field, FormModal } from "./forms";
import { CustomSelect } from "./custom-select";
import type { CycleAlignment } from "@/db/budget";
import type { categoryRules } from "@/db/schema";
import { formatMoney } from "@/domain/money";

type ComparisonOption<T extends string = string> = { value: T; label: string };

export function MultiCycleControls({ view, count, countOptions, selectedMonth, currentSelection, range, rangeOptions, cycleOptions }: {
  view: "multi" | "multi-calendar";
  count: string; countOptions: string[]; selectedMonth?: string; currentSelection: string; range: CycleAlignment;
  rangeOptions: ComparisonOption<CycleAlignment>[]; cycleOptions: ComparisonOption[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selection, setSelection] = useOptimistic({ count, range, month: selectedMonth });
  const calendar = view === "multi-calendar";
  const unit = calendar ? "month" : "cycle";
  const change = (patch: Partial<typeof selection>) => {
    const next = { ...selection, ...patch };
    const parameters = new URLSearchParams({ view, cycles: next.count, range: next.range });
    if (next.month) parameters.set("cycle", next.month);
    startTransition(() => {
      setSelection(next);
      router.replace(`/?${parameters}`, { scroll: false });
    });
  };
  return <div className="cycle-comparison-controls" role="group" aria-label={calendar ? "Multi-month controls" : "Multi-cycle controls"} aria-busy={pending}>
    <div className="cycle-count">{calendar ? "Month" : "Cycle"}
      <CustomSelect compact ariaLabel={calendar ? "Month" : "Cycle"} value={selection.month ?? currentSelection}
        options={cycleOptions} onChange={(next) => change({ month: next })} />
    </div>
    <div className="cycle-count">Show
      <CustomSelect compact ariaLabel={calendar ? "Months to show" : "Cycles to show"} value={selection.count}
        options={countOptions.map((option) => ({ value: option, label: `${option} ${unit}s` }))}
        onChange={(next) => change({ count: next })} />
    </div>
    <div className="cycle-count">Range
      <CustomSelect compact ariaLabel="Range" value={selection.range}
        options={rangeOptions} onChange={(next) => change({ range: next as CycleAlignment })} />
    </div>
  </div>;
}

export function CycleComparisonScroll({ selectedPeriod, firstVisiblePeriod, visiblePeriodCount, calendar, children }: {
  selectedPeriod: string; firstVisiblePeriod: string; visiblePeriodCount: number; calendar: boolean; children: ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const scroller = container.current;
    const selected = scroller?.querySelector(".multi-cycle-heading.selected");
    const frozen = scroller?.querySelector(".multi-category");
    if (scroller && selected && frozen && scroller.scrollWidth > scroller.clientWidth) {
      scroller.scrollLeft += selected.getBoundingClientRect().left - frozen.getBoundingClientRect().right;
    }
  }, [selectedPeriod, firstVisiblePeriod, visiblePeriodCount, calendar]);
  return <div ref={container} className="table-scroll multi-cycle-scroll" role="region" aria-label={calendar ? "Compare calendar months" : "Compare pay cycles"} tabIndex={0}>
    {children}
  </div>;
}

export function BudgetCreation({ groups }: { groups: { id: string; name: string }[] }) {
  return <>
    <FormModal className="button secondary" title="New group" trigger={<><Plus size={16} /> Group</>}>
      {(close) => <ActionForm operation="group" label="Add group" onSuccess={close}>
        <Field label="Group name"><input name="name" required /></Field>
        <Field label="Group type"><CustomSelect name="isIncome" ariaLabel="Group type" defaultValue=""
          options={[{ value: "", label: "Expense" }, { value: "on", label: "Income" }]} /></Field>
      </ActionForm>}
    </FormModal>
    <FormModal className="button primary" title="New category" trigger={<><Plus size={16} /> Category</>} disabled={!groups.length}>
      {(close) => <ActionForm operation="category" label="Add category" onSuccess={close}>
        <Field label="Category name"><input name="name" required /></Field>
        <Field label="Group"><CustomSelect name="groupId" ariaLabel="Group" defaultValue={groups[0]?.id ?? ""}
          options={groups.map(({ id, name }) => ({ value: id, label: name }))} /></Field>
      </ActionForm>}
    </FormModal>
  </>;
}

export function AllocationCell({ cycleId, categoryId, name, amount, symbol, decimals }: {
  cycleId: number; categoryId: string; name: string; amount: number; symbol: string; decimals: number;
}) {
  const [editing, setEditing] = useState(false);
  if (!editing) return <button type="button" className="amount-edit number" title={formatMoney(amount, symbol, decimals)}
    aria-label={`Edit ${name} allocation ${formatMoney(amount, symbol, decimals)}`}
    onClick={() => setEditing(true)}>{formatMoney(amount, symbol, decimals)}</button>;
  return <ActionForm operation="allocate" embedded className="allocation-form" onSuccess={() => setEditing(false)}>
    <input type="hidden" name="cycleId" value={cycleId} />
    <input type="hidden" name="categoryId" value={categoryId} />
    <input name="amount" inputMode="decimal" autoFocus onFocus={(event) => event.currentTarget.select()}
      aria-label={`${name} allocation`} defaultValue={formatMoney(amount, "", decimals, false)}
      onKeyDown={(event) => { if (event.key === "Escape") setEditing(false); }} required />
    <button className="icon-button" type="submit" aria-label="Save allocation"><Check size={15} /></button>
  </ActionForm>;
}

type Rule = typeof categoryRules.$inferSelect;

function RuleForm({ rule, name, id, targets, decimals, close }: {
  rule?: Rule; name: string; id: string; targets: { id: string; name: string }[]; decimals: number; close: () => void;
}) {
  const [rollover, setRollover] = useState<string>(rule?.rolloverMode ?? "carry_over");
  const [goal, setGoal] = useState<string>(rule?.fundingGoalType ?? "none");
  const [bill, setBill] = useState(rule?.isFixedBill ?? false);
  return <ActionForm operation="category-rule" onSuccess={close} label="Save rules">
    <input type="hidden" name="categoryId" value={id} />
    <p className="muted">Rules for {name} apply from the current pay cycle.</p>
    <Field label="Rollover at cycle close"><CustomSelect name="rolloverMode" ariaLabel="Rollover at cycle close" value={rollover}
      options={[
        { value: "carry_over", label: "Carry balance forward" },
        { value: "reset_zero", label: "Reset to zero" },
        { value: "sweep_to_category", label: "Sweep surplus to another category" },
      ]}
      onChange={setRollover} /></Field>
    {rollover === "sweep_to_category" && <Field label="Sweep to"><CustomSelect name="sweepTargetId" ariaLabel="Sweep to"
      defaultValue={rule?.sweepTargetId ?? ""}
      options={[{ value: "", label: "Choose a category" }, ...targets.map((target) => ({ value: target.id, label: target.name }))]} /></Field>}
    <Field label="Funding goal"><CustomSelect name="fundingGoalType" ariaLabel="Funding goal" value={goal}
      options={[
        { value: "none", label: "None" },
        { value: "fixed_per_cycle", label: "Fixed amount per cycle" },
        { value: "target_by_date", label: "Target amount by date" },
        { value: "cap_max", label: "Maximum envelope balance" },
      ]}
      onChange={setGoal} /></Field>
    {goal !== "none" && <Field label="Goal amount"><input name="fundingGoalAmount" inputMode="decimal" required
      defaultValue={rule?.fundingGoalAmount != null ? formatMoney(rule.fundingGoalAmount, "", decimals, false) : ""} /></Field>}
    {goal === "target_by_date" && <Field label="Target date"><input type="date" name="fundingTargetDate" required defaultValue={rule?.fundingTargetDate ?? ""} /></Field>}
    <label className="checkbox-label"><input type="checkbox" name="isFixedBill" checked={bill} onChange={(event) => setBill(event.target.checked)} /> Recurring fixed bill</label>
    {bill && <Field label="Expected day of month"><input name="dueDay" type="number" min={1} max={31} defaultValue={rule?.dueDay ?? ""} /></Field>}
  </ActionForm>;
}

export function EditCategory({ rule, id, name, targets, decimals }: {
  rule?: Rule; id: string; name: string; targets: { id: string; name: string }[]; decimals: number;
}) {
  return <FormModal title={`${name} rules`} className="icon-button row-settings" aria-label={`Edit ${name} rules`} trigger={<Settings2 size={16} />}>
    {(close) => <RuleForm {...{ rule, id, name, targets, decimals, close }} />}
  </FormModal>;
}
export function BudgetShortcuts({ cycleId }: { cycleId: number }) {
  return <FormModal className="button secondary" title="Budget shortcuts" trigger="Budget shortcuts">
    {(close) => <ActionForm operation="budget-shortcut" label="Apply to selected cycle" onSuccess={close}>
      <input type="hidden" name="cycleId" value={cycleId} />
      <Field label="Choose a shortcut"><CustomSelect name="method" ariaLabel="Choose a shortcut" defaultValue="fund_goals"
        options={[
          { value: "fund_goals", label: "Fund goals with available money" },
          { value: "copy_previous", label: "Copy previous assignments into unassigned envelopes" },
        ]} /></Field>
      <p className="muted">Goal funding follows the envelope order and stops when available funds run out. Copying assignments can make Available to budget negative.</p>
    </ActionForm>}
  </FormModal>;
}
