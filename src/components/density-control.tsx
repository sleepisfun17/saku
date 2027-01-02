"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { m } from "motion/react";
import { DENSITY_COOKIE, type BudgetDensity } from "./budget-preferences";
import { SPRING_CONTROL } from "./motion";

export function useDensity(density: BudgetDensity) {
  const router = useRouter();
  const [current, setCurrent] = useOptimistic(density);
  const [pending, startTransition] = useTransition();

  const choose = (next: BudgetDensity) => {
    if (next === current) return;
    document.cookie = `${DENSITY_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    startTransition(() => {
      setCurrent(next);
      router.refresh();
    });
  };
  return [current, choose, pending] as const;
}

export function DensityControl({ density, locale }: { density: BudgetDensity; locale: "en" | "id" }) {
  const [current, choose, pending] = useDensity(density);

  return (
    <div
      className="density-toggle"
      role="group"
      aria-label={locale === "id" ? "Kepadatan baris" : "Row density"}
      aria-busy={pending}
    >
      <button
        type="button"
        className="button secondary"
        aria-pressed={current === "compact"}
        onClick={() => choose("compact")}
      >
        {current === "compact" && <m.span layoutId="density-pill" className="shared-pill" transition={SPRING_CONTROL} aria-hidden="true" />}
        <span>{locale === "id" ? "Padat" : "Compact"}</span>
      </button>
      <button
        type="button"
        className="button secondary"
        aria-pressed={current === "comfortable"}
        onClick={() => choose("comfortable")}
      >
        {current === "comfortable" && <m.span layoutId="density-pill" className="shared-pill" transition={SPRING_CONTROL} aria-hidden="true" />}
        <span>{locale === "id" ? "Lega" : "Comfortable"}</span>
      </button>
    </div>
  );
}
