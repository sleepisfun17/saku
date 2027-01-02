"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { m, useReducedMotion } from "motion/react";
import { useLocale } from "@/i18n/client";
import { EASE_EXIT, EASE_OUT } from "./motion";

export function BudgetActivityDrawer({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { t } = useLocale();
  const reducedMotion = useReducedMotion();
  const closeRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const closeTimer = useRef<number | null>(null);
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const activeElement = useRef<HTMLElement | null>(null);

  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    closeTimer.current = window.setTimeout(() => router.back(), 150);
  }, [router]);

  useEffect(() => {
    activeElement.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      // A dialog opened from the list handles its own keys, and may already be gone after Escape.
      if (event.defaultPrevented || drawerRef.current?.querySelector("dialog[open]")) return;
      if (event.key === "Escape") close();
      if (event.key === "Tab") {
        const focusable = drawerRef.current?.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])");
        if (!focusable?.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && (document.activeElement === first || !drawerRef.current?.contains(document.activeElement))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !drawerRef.current?.contains(document.activeElement))) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
      if (activeElement.current?.isConnected) activeElement.current.focus();
    };
  }, [close]);

  return <m.div className="activity-drawer-backdrop" initial={{ opacity: 0 }} animate={{ opacity: closing ? 0 : 1 }} transition={{ duration: closing ? 0.14 : 0.18, ease: closing ? EASE_EXIT : EASE_OUT }}
    onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
    <m.aside ref={drawerRef} className="activity-drawer" role="dialog" aria-modal="true" aria-label={t.budget.activityTitle}
      initial={{ clipPath: reducedMotion ? "inset(0)" : "inset(0 0 0 100%)", opacity: reducedMotion ? 0 : 1 }}
      animate={{ clipPath: closing && !reducedMotion ? "inset(0 0 0 100%)" : "inset(0)", opacity: closing ? 0 : 1 }}
      transition={{ duration: closing ? 0.14 : 0.22, ease: closing ? EASE_EXIT : EASE_OUT }}>
      <div className="activity-drawer-toolbar"><button ref={closeRef} type="button" className="icon-button" onClick={close} aria-label={t.common.closeDialog}>
        <X size={18} />
      </button></div>
      <div className="activity-drawer-content">{children}</div>
    </m.aside>
  </m.div>;
}
