"use client";

import Link from "next/link";
import { CircleHelp } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { EASE_EXIT, EASE_OUT } from "./motion";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useLocale } from "@/i18n/client";
import type { Messages } from "@/i18n";
import type { GuideAnchor } from "@/i18n/guide";

type Topic = keyof Messages["help"]["tips"];

const anchors: Record<Topic, GuideAnchor> = {
  availableToBudget: "available-to-budget",
  activity: "envelope-budgeting",
  rollover: "leftovers",
  fundingGoal: "envelope-budgeting",
  shortcuts: "envelope-budgeting",
  weekendHoliday: "pay-cycles",
  currencyDecimals: "glossary",
  forecastBalances: "forecast",
  safeToSpend: "forecast",
  reconcile: "transactions-and-reconciling",
  trackAsUtang: "utang",
};

const popoverWidth = 280;
const unplacedStyle: CSSProperties = { position: "fixed", visibility: "hidden" };

/** A label with its help icon. The icon stays on the line of the last word. */
export function TipLabel({ text, topic }: { text: string; topic: Topic }) {
  const last = text.lastIndexOf(" ") + 1;
  return <>{text.slice(0, last)}<span className="tip-label">{text.slice(last)}<HelpTip topic={topic} /></span></>;
}

export function HelpTip({ topic, learnMore = true }: { topic: Topic; learnMore?: boolean }) {
  const { t } = useLocale();
  const id = useId();
  const [open, setOpen] = useState(false);
  // Out of the layout and invisible until placed, so the first open can't shift the button it measures.
  const [style, setStyle] = useState<CSSProperties>(unplacedStyle);
  const rootRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const height = popoverRef.current?.offsetHeight ?? 120;
      const openUp = window.innerHeight - rect.bottom - 8 < height && rect.top - 8 > window.innerHeight - rect.bottom - 8;
      const width = Math.min(popoverWidth, window.innerWidth - 16);
      setStyle({
        position: "fixed", zIndex: 60, width,
        ...(openUp ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
        left: Math.max(8, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8)),
      });
    };
    place();
    const onScroll = (event: Event) => {
      if (popoverRef.current && event.target instanceof Node && popoverRef.current.contains(event.target)) return;
      setOpen(false);
    };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll, true);
      setStyle(unplacedStyle);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node | null)) setOpen(false); };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  return <span className="help-tip" ref={rootRef} onKeyDown={(event) => {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
    }
  }}>
    <button ref={buttonRef} type="button" className="help-tip-button" aria-label={t.help.label} aria-expanded={open}
      aria-controls={open ? id : undefined} aria-haspopup="dialog" onClick={() => setOpen((value) => !value)}>
      <CircleHelp size={14} aria-hidden="true" />
    </button>
    <AnimatePresence>
      {open && <m.div ref={popoverRef} id={id} role="dialog" aria-label={t.help.label} className="help-popover" style={style}
        initial={{ opacity: 0, scale: 0.96, y: -4 }}
        animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.16, ease: EASE_OUT } }}
        exit={{ opacity: 0, scale: 0.96, y: -4, transition: { duration: 0.11, ease: EASE_EXIT } }}>
        <p>{t.help.tips[topic]}</p>
        {learnMore && <Link href={`/guide#${anchors[topic]}`} className="text-link" onClick={() => setOpen(false)}>{t.help.learnMore}</Link>}
      </m.div>}
    </AnimatePresence>
  </span>;
}
