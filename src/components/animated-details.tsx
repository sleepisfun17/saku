"use client";

import { AnimatePresence, m } from "motion/react";
import { useState, type ReactNode } from "react";

export function AnimatedDetails({ className, summary, children }: { className: string; summary: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <section className={className}>
    <button type="button" className="animated-details-summary" aria-expanded={open} onClick={() => setOpen((value) => !value)}>{summary}</button>
    <AnimatePresence initial={false}>
      {open && <m.div className="animated-details-content" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}>
        <div>{children}</div>
      </m.div>}
    </AnimatePresence>
  </section>;
}

export function ActivityEntrance({ children }: { children: ReactNode }) {
  return <m.div initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}>{children}</m.div>;
}

export function StaggeredPanel({ children, index }: { children: ReactNode; index: number }) {
  return <m.section className="panel" initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay: Math.min(index, 5) * 0.035, ease: [0.22, 1, 0.36, 1] }}>{children}</m.section>;
}
