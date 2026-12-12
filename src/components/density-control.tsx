"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

export type BudgetDensity = "compact" | "comfortable";
export const DENSITY_COOKIE = "saku-budget-density";
export const CYCLES_COOKIE = "saku-budget-cycles";

export function DensityControl({ density, locale }: { density: BudgetDensity; locale: "en" | "id" }) {
  const router = useRouter();
  const [current, setCurrent] = useState<BudgetDensity>(density);
  const [pending, startTransition] = useTransition();

  const choose = (next: BudgetDensity) => {
    if (next === current) return;
    setCurrent(next);
    document.cookie = `${DENSITY_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    startTransition(() => {
      router.refresh();
    });
  };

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
        {locale === "id" ? "Padat" : "Compact"}
      </button>
      <button
        type="button"
        className="button secondary"
        aria-pressed={current === "comfortable"}
        onClick={() => choose("comfortable")}
      >
        {locale === "id" ? "Lega" : "Comfortable"}
      </button>
    </div>
  );
}
