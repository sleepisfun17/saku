"use client";

import { useLayoutEffect, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check, Plus, Settings2 } from "lucide-react";
import { useLocale } from "@/i18n/client";
import { fill } from "@/i18n";
import { ActionForm, Field, FormModal } from "./forms";
import { DateField } from "./date-field";
import { CustomSelect } from "./custom-select";
import type { CycleAlignment } from "@/db/budget";
import type { categoryRules } from "@/db/schema";
import { formatMoney, formatMoneyInput, sumMoney } from "@/domain/money";
import { fundingRepeatOptions } from "@/domain/envelopeEngine";
import { HelpTip } from "./help-tip";
import { RollingMoney } from "./motion";
import { CYCLES_COOKIE, RANGE_COOKIE } from "./budget-preferences";
import { showPageProgress } from "./page-progress";

type ComparisonOption<T extends string = string> = { value: T; label: string };

export function MultiCycleControls({ calendar, count, countOptions, selectedMonth, currentSelection, range, rangeOptions, cycleOptions }: {
  calendar: boolean;
  count: string; countOptions: string[]; selectedMonth?: string; currentSelection: string; range: CycleAlignment;
  rangeOptions: ComparisonOption<CycleAlignment>[]; cycleOptions: ComparisonOption[];
}) {
  const { t } = useLocale();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selection, setSelection] = useOptimistic({ count, range, month: selectedMonth });
  const isMulti = Number(selection.count) > 1;
  const unit = (option: string) => option === "1" ? (calendar ? t.budget.monthUnit : t.budget.cycleUnit) : calendar ? t.budget.monthsUnit : t.budget.cyclesUnit;
  const change = (patch: Partial<typeof selection>) => {
    const next = { ...selection, ...patch };
    if (patch.count) {
      document.cookie = `${CYCLES_COOKIE}=${next.count}; path=/; max-age=31536000; samesite=lax`;
    }
    if (patch.range) {
      document.cookie = `${RANGE_COOKIE}=${next.range}; path=/; max-age=31536000; samesite=lax`;
    }
    const parameters = new URLSearchParams();
    if (calendar) parameters.set("view", "calendar");
    parameters.set("cycles", next.count);
    if (Number(next.count) > 1) parameters.set("range", next.range);
    if (next.month) parameters.set("cycle", next.month);
    showPageProgress(`/?${parameters}`);
    startTransition(() => {
      setSelection(next);
      router.replace(`/?${parameters}`, { scroll: false });
    });
  };
  return <div className="cycle-comparison-controls" role="group" aria-label={calendar ? t.budget.multiCalendarView : t.budget.multiCycleView} aria-busy={pending}>
    {isMulti && <div className="cycle-count">{calendar ? t.budget.monthLabel : t.budget.cycleLabel}
      <CustomSelect compact ariaLabel={calendar ? t.budget.monthLabel : t.budget.cycleLabel} value={selection.month ?? currentSelection}
        options={cycleOptions} onChange={(next) => change({ month: next })} />
    </div>}
    <div className="cycle-count">{t.budget.showLabel}
      <CustomSelect compact ariaLabel={t.budget.showLabel} value={selection.count}
        options={countOptions.map((option) => ({ value: option, label: `${option} ${unit(option)}` }))}
        onChange={(next) => change({ count: next })} />
    </div>
    {isMulti && <div className="cycle-count">{t.budget.rangeLabel}
      <CustomSelect compact ariaLabel={t.budget.rangeLabel} value={selection.range}
        options={rangeOptions} onChange={(next) => change({ range: next as CycleAlignment })} />
    </div>}
  </div>;
}

export function CycleComparisonScroll({ selectedPeriod, firstVisiblePeriod, visiblePeriodCount, calendar, children }: {
  selectedPeriod: string; firstVisiblePeriod: string; visiblePeriodCount: number; calendar: boolean; children: ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null);
  const text = useLocale().t.ui;
  useLayoutEffect(() => {
    const scroller = container.current;
    const selected = scroller?.querySelector(".multi-cycle-heading.selected");
    const frozen = scroller?.querySelector(".multi-category");
    if (scroller && selected && frozen && scroller.scrollWidth > scroller.clientWidth) {
      scroller.scrollLeft += selected.getBoundingClientRect().left - frozen.getBoundingClientRect().right;
    }
  }, [selectedPeriod, firstVisiblePeriod, visiblePeriodCount, calendar]);
  return <div ref={container} className="table-scroll multi-cycle-scroll" role="region" aria-label={calendar ? text.compareMonths : text.compareCycles} tabIndex={0}>
    {children}
  </div>;
}

export function GroupForm({ close }: { close: () => void }) {
  const { t } = useLocale();
  return <ActionForm operation="group" label={t.budget.addGroup} onSuccess={close}>
    <Field label={t.budget.groupName}><input name="name" required /></Field>
    <Field label={t.budget.groupType}><CustomSelect name="isIncome" ariaLabel={t.budget.groupType} defaultValue=""
      options={[{ value: "", label: t.budget.expense }, { value: "on", label: t.budget.income }]} /></Field>
  </ActionForm>;
}

export function CategoryForm({ groups, close }: { groups: { id: string; name: string }[]; close: () => void }) {
  const { t } = useLocale();
  return <ActionForm operation="category" label={t.budget.addCategory} onSuccess={close}>
    <Field label={t.budget.categoryName}><input name="name" required /></Field>
    <Field label={t.budget.group}><CustomSelect name="groupId" ariaLabel={t.budget.group} defaultValue={groups[0]?.id ?? ""}
      options={groups.map(({ id, name }) => ({ value: id, label: name }))} /></Field>
  </ActionForm>;
}

export function BudgetCreation({ groups }: { groups: { id: string; name: string }[] }) {
  const { t } = useLocale();
  return <>
    <FormModal className="button secondary" title={t.budget.newGroupTitle} trigger={<><Plus size={16} /> {t.budget.newGroup}</>}>
      {(close) => <GroupForm close={close} />}
    </FormModal>
    <FormModal className="button primary" title={t.budget.newCategoryTitle} trigger={<><Plus size={16} /> {t.budget.newCategory}</>} disabled={!groups.length}>
      {(close) => <CategoryForm groups={groups} close={close} />}
    </FormModal>
  </>;
}

export function AllocationCell({ cycleId, categoryId, name, amount, symbol, decimals }: {
  cycleId: number; categoryId: string; name: string; amount: number; symbol: string; decimals: number;
}) {
  const [editing, setEditing] = useState(false);
  const text = useLocale().t.ui;
  // While editing, the hidden amount keeps its place and the form lies over it, so the table doesn't move.
  return <span className="allocation-cell"><button type="button" className="amount-edit number" data-editing={editing || undefined}
    title={formatMoney(amount, symbol, decimals)} aria-label={fill(text.editAllocation, { name, amount: formatMoney(amount, symbol, decimals) })}
    onClick={() => setEditing(true)}><RollingMoney amount={amount} symbol={symbol} decimals={decimals} /></button>
  {editing && <ActionForm operation="allocate" embedded className="allocation-form" onSuccess={() => setEditing(false)}>
    <input type="hidden" name="cycleId" value={cycleId} />
    <input type="hidden" name="categoryId" value={categoryId} />
    <input name="amount" inputMode="decimal" autoFocus onFocus={(event) => event.currentTarget.select()}
      aria-label={fill(text.allocationFor, { name })} defaultValue={formatMoneyInput(amount, symbol, decimals)}
      onKeyDown={(event) => { if (event.key === "Escape") setEditing(false); }} required />
    <button className="icon-button" type="submit" aria-label={text.saveAllocation}><Check size={15} /></button>
  </ActionForm>}</span>;
}

/** Puts the amount a bill still needs in its envelope with one click. It sends the new total, so a double click can't add twice. */
export function AddSaving({ cycleId, categoryId, name, budgeted, amount, symbol, decimals }: {
  cycleId: number; categoryId: string; name: string; budgeted: number; amount: number; symbol: string; decimals: number;
}) {
  const text = useLocale().t.budget;
  const shown = formatMoney(amount, symbol, decimals);
  return <ActionForm operation="allocate" embedded className="saving-add">
    <input type="hidden" name="cycleId" value={cycleId} />
    <input type="hidden" name="categoryId" value={categoryId} />
    <input type="hidden" name="amount" value={formatMoneyInput(sumMoney([budgeted, amount]), symbol, decimals)} />
    <button type="submit" aria-label={fill(text.savingAddTo, { amount: shown, name })}>{fill(text.savingAdd, { amount: shown })}</button>
  </ActionForm>;
}

type Rule = typeof categoryRules.$inferSelect;

function RuleFields({ rule, targets, symbol, decimals }: {
  rule?: Rule; targets: { id: string; name: string }[]; symbol: string; decimals: number;
}) {
  const { t } = useLocale();
  const [rollover, setRollover] = useState<string>(rule?.rolloverMode ?? "carry_over");
  const [goal, setGoal] = useState<string>(rule?.fundingGoalType ?? "none");
  const [bill, setBill] = useState(rule?.isFixedBill ?? false);
  return <>
    <p className="muted">{t.budget.rulesNote}</p>
    <Field label={t.budget.rolloverAtClose} help={<HelpTip topic="rollover" />}><CustomSelect name="rolloverMode" ariaLabel={t.budget.rolloverAtClose} value={rollover}
      options={[
        { value: "carry_over", label: t.budget.carryForward },
        { value: "reset_zero", label: t.budget.resetToZero },
        { value: "sweep_to_category", label: t.budget.sweepSurplus },
      ]}
      onChange={setRollover} /></Field>
    {rollover === "sweep_to_category" && <Field label={t.budget.sweepToLabel}><CustomSelect name="sweepTargetId" ariaLabel={t.budget.sweepToLabel}
      defaultValue={rule?.sweepTargetId ?? ""}
      options={[{ value: "", label: t.budget.chooseCategory }, ...targets.map((target) => ({ value: target.id, label: target.name }))]} /></Field>}
    <Field label={t.budget.fundingGoal} help={<HelpTip topic="fundingGoal" />}><CustomSelect name="fundingGoalType" ariaLabel={t.budget.fundingGoal} value={goal}
      options={[
        { value: "none", label: t.budget.goalNone },
        { value: "fixed_per_cycle", label: t.budget.goalFixed },
        { value: "target_by_date", label: t.budget.goalTargetDate },
        { value: "cap_max", label: t.budget.goalCapMax },
      ]}
      onChange={setGoal} /></Field>
    {goal !== "none" && <Field label={t.budget.goalAmount}><input name="fundingGoalAmount" inputMode="decimal" required
      defaultValue={rule?.fundingGoalAmount != null ? formatMoneyInput(rule.fundingGoalAmount, symbol, decimals) : ""} /></Field>}
    {goal === "target_by_date" && <Field label={t.budget.targetDate}><DateField name="fundingTargetDate" required defaultValue={rule?.fundingTargetDate ?? ""} /></Field>}
    {goal === "target_by_date" && <Field label={t.budget.goalRepeat} hint={t.budget.goalRepeatHint}><CustomSelect name="fundingRepeatMonths"
      ariaLabel={t.budget.goalRepeat} defaultValue={String(rule?.fundingRepeatMonths ?? 0)}
      options={[
        { value: "0", label: t.budget.goalRepeatNone },
        ...fundingRepeatOptions.map((months) => ({ value: String(months), label: t.budget.goalRepeatEvery[months] })),
        ...(rule?.fundingRepeatMonths && !fundingRepeatOptions.some((months) => months === rule.fundingRepeatMonths)
          ? [{ value: String(rule.fundingRepeatMonths), label: `${rule.fundingRepeatMonths}` }] : []),
      ]} /></Field>}
    <label className="checkbox-label"><input type="checkbox" name="isFixedBill" checked={bill} onChange={(event) => setBill(event.target.checked)} /> {t.budget.fixedBill}</label>
    {bill && <Field label={t.budget.dueDayOfMonth}><input name="dueDay" type="number" min={1} max={31} defaultValue={rule?.dueDay ?? ""} /></Field>}
  </>;
}

export function EditCategory({ rule, id, name, groupId, hidden, isIncome, groups, targets, symbol, decimals }: {
  rule?: Rule; id: string; name: string; groupId: string; hidden: boolean; isIncome: boolean;
  groups: { id: string; name: string; isIncome: boolean }[]; targets: { id: string; name: string }[]; symbol: string; decimals: number;
}) {
  const { t } = useLocale();
  const matchingGroups = groups.filter((group) => group.isIncome === isIncome);
  return <FormModal title={`${name} · ${t.budget.rulesTitle}`} className="icon-button row-settings" aria-label={`${t.common.edit} ${name}`} trigger={<Settings2 size={16} />}>
    {(close) => <div style={{ display: "grid", gap: "1rem" }}>
      <ActionForm operation="category-update" onSuccess={close} label={t.budget.saveCategory}>
        <input type="hidden" name="id" value={id} />
        <h3>{t.budget.categoryDetails}</h3>
        <Field label={t.budget.categoryName}><input name="name" defaultValue={name} required /></Field>
        <Field label={t.budget.group}><CustomSelect name="groupId" ariaLabel={t.budget.group} defaultValue={groupId}
          options={matchingGroups.map((group) => ({ value: group.id, label: group.name }))} /></Field>
        <label className="checkbox-label"><input type="checkbox" name="hidden" defaultChecked={hidden} /> {t.budget.hideCategory}</label>
        {!isIncome && <><hr />
          <h3>{t.budget.rulesHeading}</h3>
          <RuleFields {...{ rule, targets, symbol, decimals }} /></>}
      </ActionForm>
      <hr />
      <ActionForm danger operation="category-delete" onSuccess={close} label={t.budget.deleteCategory}>
        <input type="hidden" name="id" value={id} />
        <p className="muted">{t.budget.deleteCategoryConfirm}</p>
      </ActionForm>
    </div>}
  </FormModal>;
}

export function EditCategoryGroup({ id, name, hidden }: { id: string; name: string; hidden: boolean }) {
  const { t } = useLocale();
  return <FormModal title={`${name} · ${t.budget.editGroupTitle}`} className="icon-button row-settings" aria-label={`${t.common.edit} ${name}`} trigger={<Settings2 size={15} />}>
    {(close) => <div style={{ display: "grid", gap: "1rem" }}>
      <ActionForm operation="group-update" onSuccess={close} label={t.budget.saveGroup}>
        <input type="hidden" name="id" value={id} />
        <Field label={t.budget.groupName}><input name="name" defaultValue={name} required /></Field>
        <label className="checkbox-label"><input type="checkbox" name="hidden" defaultChecked={hidden} /> {t.budget.hideGroup}</label>
      </ActionForm>
      <hr />
      <ActionForm danger operation="group-delete" onSuccess={close} label={t.budget.deleteGroup}>
        <input type="hidden" name="id" value={id} />
        <p className="muted">{t.budget.deleteGroupConfirm}</p>
      </ActionForm>
    </div>}
  </FormModal>;
}
export function ShortcutForm({ cycleId, close }: { cycleId: number; close: () => void }) {
  const { t } = useLocale();
  return <ActionForm operation="budget-shortcut" label={t.budget.applyCycle} onSuccess={close}>
    <input type="hidden" name="cycleId" value={cycleId} />
    <Field label={t.budget.chooseShortcut}><CustomSelect name="method" ariaLabel={t.budget.chooseShortcut} defaultValue="fund_goals"
      options={[
        { value: "fund_goals", label: t.budget.fundGoals },
        { value: "copy_previous", label: t.budget.copyPrevious },
      ]} /></Field>
    <p className="muted">{t.budget.shortcutNote}</p>
  </ActionForm>;
}

export function BudgetShortcuts({ cycleId }: { cycleId: number }) {
  const { t } = useLocale();
  return <FormModal className="button secondary" title={t.budget.shortcutTitle} trigger={t.budget.shortcuts}>
    {(close) => <ShortcutForm cycleId={cycleId} close={close} />}
  </FormModal>;
}
