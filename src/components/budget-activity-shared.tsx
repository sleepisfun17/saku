"use client";

import { m } from "motion/react";

export function SharedActivityTotal({ layoutId, children }: { layoutId: string; children: string }) {
  return <m.span layoutId={layoutId} className="budget-activity-shared">{children}</m.span>;
}
