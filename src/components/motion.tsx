"use client";

import { AnimatePresence, LazyMotion, MotionConfig, domMax, m, useReducedMotion } from "motion/react";
import type { CSSProperties, ReactNode } from "react";
import { formatMoney } from "@/domain/money";

export const SPRING_CONTROL = {
  type: "spring" as const,
  stiffness: 420,
  damping: 32,
  mass: 0.8,
};

export const EASE_OUT = [0.22, 1, 0.36, 1] as const;
export const EASE_EXIT = [0.4, 0, 1, 1] as const;
export const STAGGER_STEP = 0.035;

export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={domMax}>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}

export function RollingMoney({
  amount,
  symbol,
  decimals,
  className,
}: {
  amount: number;
  symbol: string;
  decimals: number;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const formatted = formatMoney(amount, symbol, decimals);
  // Lets the metric cards shrink a long amount until it fits.
  const style = { "--chars": formatted.length } as CSSProperties;

  if (reduced) {
    return <span className={className ? `number ${className}` : "number"} style={style}>{formatted}</span>;
  }

  return (
    <span className={className ? `number rolling-money ${className}` : "number rolling-money"} style={style} aria-label={formatted}>
      <span className="sr-only">{formatted}</span>
      <span aria-hidden="true" className="rolling-money-track">
        {Array.from(formatted).map((char, index) => {
          const isDigit = char >= "0" && char <= "9";
          if (!isDigit) {
            return (
              <span key={`sep-${index}-${char}`} className="rolling-money-sep">
                {char}
              </span>
            );
          }
          return (
            <span key={`pos-${formatted.length - index}`} className="rolling-money-slot">
              <AnimatePresence mode="popLayout" initial={false}>
                <m.span
                  key={char}
                  initial={{ y: "0.45em", opacity: 0 }}
                  animate={{ y: "0em", opacity: 1 }}
                  exit={{ y: "-0.45em", opacity: 0 }}
                  transition={{ duration: 0.18, ease: EASE_OUT }}
                  className="rolling-money-digit"
                >
                  {char}
                </m.span>
              </AnimatePresence>
            </span>
          );
        })}
      </span>
    </span>
  );
}
