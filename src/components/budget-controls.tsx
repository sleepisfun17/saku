"use client";

import { useLayoutEffect, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check, Plus, Settings2 } from "lucide-react";
import { ActionForm, Field, FormModal } from "./forms";
import type { categoryRules } from "@/db/schema";
import { formatMoney } from "@/domain/money";

export function MultiCycleCount({ count, options, selectedMonth }: { count: string; options: string[]; selectedMonth?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [chosenCount, setChosenCount] = useOptimistic(count);
  return <label className="cycle-count">Show
    <select aria-label="Cycles to show" aria-busy={pending} value={chosenCount} onChange={(event) => {
      const cycles = event.target.value;
      const parameters = new URLSearchParams({ view: "multi", cycles });
      if (selectedMonth) parameters.set("cycle", selectedMonth);
      startTransition(() => {
        setChosenCount(cycles);
        router.replace(`/?${parameters}`, { scroll: false });
      });
    }}>
      {options.map((option) => <option key={option} value={option}>{option} cycles</option>)}
    </select>
  </label>;
}

export function CycleComparisonScroll({ selectedCycleId, visibleCycleCount, children }: {
  selectedCycleId: number; visibleCycleCount: number; children: ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const scroller = container.current;
    const selected = scroller?.querySelector(".multi-cycle-heading.selected");
    const frozen = scroller?.querySelector(".multi-category");
    if (scroller && selected && frozen && scroller.scrollWidth > scroller.clientWidth) {
      scroller.scrollLeft += selected.getBoundingClientRect().left - frozen.getBoundingClientRect().right;
    }
  }, [selectedCycleId, visibleCycleCount]);
  return <div ref={container} className="table-scroll multi-cycle-scroll" role="region" aria-label="Compare pay cycles" tabIndex={0}>
    {children}
  </div>;
}

export function BudgetCreation({ groups }: { groups: { id: string; name: string }[] }) {
  return <>
    <FormModal className="button secondary" title="New group" trigger={<><Plus size={16} /> Group</>}>
      {(close) => <ActionForm operation="group" label="Add group" onSuccess={close}>
        <Field label="Group name"><input name="name" required /></Field>
        <Field label="Group type"><select name="isIncome"><option value="">Expense</option><option value="on">Income</option></select></Field>
      </ActionForm>}
    </FormModal>
    <FormModal className="button primary" title="New category" trigger={<><Plus size={16} /> Category</>} disabled={!groups.length}>
      {(close) => <ActionForm operation="category" label="Add category" onSuccess={close}>
        <Field label="Category name"><input name="name" required /></Field>
        <Field label="Group"><select name="groupId" required>{groups.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></Field>
      </ActionForm>}
    </FormModal>
  </>;
}

export function AllocationCell({ cycleId, categoryId, name, amount, symbol, decimals }: {
  cycleId: number; categoryId: string; name: string; amount: number; symbol: string; decimals: number;
}) {
  const [editing, setEditing] = useState(false);
  if (!editing) return <button type="button" className="amount-edit number" aria-label={`Edit ${name} allocation ${formatMoney(amount, symbol, decimals)}`}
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
    <Field label="Rollover at cycle close"><select name="rolloverMode" value={rollover} onChange={(event) => setRollover(event.target.value)}>
      <option value="carry_over">Carry balance forward</option><option value="reset_zero">Reset to zero</option><option value="sweep_to_category">Sweep surplus to another category</option>
    </select></Field>
    {rollover === "sweep_to_category" && <Field label="Sweep to"><select name="sweepTargetId" defaultValue={rule?.sweepTargetId ?? ""} required>
      <option value="">Choose a category</option>{targets.map((target) => <option key={target.id} value={target.id}>{target.name}</option>)}
    </select></Field>}
    <Field label="Funding goal"><select name="fundingGoalType" value={goal} onChange={(event) => setGoal(event.target.value)}>
      <option value="none">None</option><option value="fixed_per_cycle">Fixed amount per cycle</option><option value="target_by_date">Target amount by date</option><option value="cap_max">Maximum envelope balance</option>
    </select></Field>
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
      <Field label="Choose a shortcut"><select name="method">
        <option value="fund_goals">Fund goals with available money</option>
        <option value="copy_previous">Copy previous assignments into unassigned envelopes</option>
      </select></Field>
      <p className="muted">Goal funding follows the envelope order and stops when available funds run out. Copying assignments can make Available to budget negative.</p>
    </ActionForm>}
  </FormModal>;
}
