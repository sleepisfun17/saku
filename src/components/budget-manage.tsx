"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence } from "motion/react";
import { Ellipsis } from "lucide-react";
import { useLocale } from "@/i18n/client";
import { CategoryForm, GroupForm, ShortcutForm } from "./budget-controls";
import type { BudgetDensity } from "./budget-preferences";
import { ContextMenu, type MenuItem } from "./context-menu";
import { useDensity } from "./density-control";
import { Modal } from "./forms";
import { showPageProgress } from "./page-progress";

type Form = "category" | "group" | "shortcuts";

/** Phones only: one menu for the budget actions that larger screens show as separate buttons. */
export function BudgetManage({ groups, shortcutCycleId, reportHref, hiddenLink, density }: {
  /** Left out where categories can't be added, as in the calendar comparison. */
  groups?: { id: string; name: string }[];
  shortcutCycleId?: number;
  reportHref?: string;
  hiddenLink?: { label: string; href: string };
  density: BudgetDensity;
}) {
  const { t } = useLocale();
  const router = useRouter();
  const trigger = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [current, chooseDensity] = useDensity(density);
  // Pressing the button while the menu is open closes it first, so the click that follows must not open it again.
  const wasOpen = useRef(false);

  const open = (next: Form) => {
    // The dialog returns focus to what had it before, and the menu is about to go away.
    trigger.current?.focus({ preventScroll: true });
    setForm(next);
  };
  const visit = (href: string) => {
    showPageProgress(href);
    router.push(href);
  };
  const items: MenuItem[] = [
    ...(groups ? [
      ...(groups.length ? [{ id: "category", label: t.budget.addCategory, onSelect: () => open("category") }] : []),
      { id: "group", label: t.budget.addGroup, onSelect: () => open("group") },
    ] : []),
    ...(shortcutCycleId !== undefined ? [{ id: "shortcuts", label: t.budget.shortcuts, onSelect: () => open("shortcuts") }] : []),
    ...(reportHref ? [{ id: "report", label: t.budget.cycleReport, separated: true, onSelect: () => visit(reportHref) }] : []),
    ...(hiddenLink ? [{ id: "hidden", label: hiddenLink.label, onSelect: () => visit(hiddenLink.href) }] : []),
    { id: "density", label: t.budget.compactRows, checked: current === "compact",
      onSelect: () => chooseDensity(current === "compact" ? "comfortable" : "compact") },
  ];
  const close = () => setForm(null);
  return <div className="phone-only">
    <button ref={trigger} type="button" className="button secondary" aria-haspopup="menu" aria-expanded={menu !== null}
      onPointerDown={() => { wasOpen.current = menu !== null; }}
      onClick={(event) => {
        if (!wasOpen.current) {
          const { right, bottom } = event.currentTarget.getBoundingClientRect();
          setMenu({ x: right, y: bottom + 6 });
        }
        wasOpen.current = false;
      }}><Ellipsis size={17} /> {t.budget.manage}</button>
    <AnimatePresence>
      {menu && <ContextMenu {...menu} alignRight label={t.budget.manage} items={items} onClose={() => setMenu(null)} />}
    </AnimatePresence>
    {form === "category" && groups && <Modal title={t.budget.newCategoryTitle} onClose={close}><CategoryForm groups={groups} close={close} /></Modal>}
    {form === "group" && <Modal title={t.budget.newGroupTitle} onClose={close}><GroupForm close={close} /></Modal>}
    {form === "shortcuts" && shortcutCycleId !== undefined &&
      <Modal title={t.budget.shortcutTitle} onClose={close}><ShortcutForm cycleId={shortcutCycleId} close={close} /></Modal>}
  </div>;
}
