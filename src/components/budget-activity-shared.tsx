"use client";

import { m } from "motion/react";
import { SPRING_CONTROL } from "./motion";

export function SharedActivityTotal({ layoutId, children }: { layoutId: string; children: string }) {
  return <m.span layoutId={layoutId} transition={SPRING_CONTROL} className="budget-activity-shared">{children}</m.span>;
}
