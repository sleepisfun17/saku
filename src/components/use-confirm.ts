"use client";

import { useRef, useState } from "react";

const doubleClickMs = 500;

/** Two-step confirmation. `confirm` returns true on the second press, but not on the second half of a double-click. */
export function useConfirm() {
  const [confirming, setConfirming] = useState(false);
  const askedAt = useRef(0);
  return {
    confirming,
    confirm: () => {
      if (!confirming) {
        askedAt.current = Date.now();
        setConfirming(true);
        return false;
      }
      if (Date.now() - askedAt.current < doubleClickMs) return false;
      setConfirming(false);
      return true;
    },
    reset: () => setConfirming(false),
  };
}
