"use client";

import { useRef, useState } from "react";

/** Ticks or clears `id`, and with Shift also every row between it and the one clicked before. */
export function selectRows(selected: ReadonlySet<string>, ids: string[], id: string, checked: boolean, from: string | null) {
  const end = ids.indexOf(id);
  const start = from === null ? -1 : ids.indexOf(from);
  const rows = start < 0 ? [id] : ids.slice(Math.min(start, end), Math.max(start, end) + 1);
  const next = new Set(selected);
  for (const row of rows) {
    if (checked) next.add(row);
    else next.delete(row);
  }
  return next;
}

export function useRowSelection() {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const last = useRef<string | null>(null);
  return {
    selected,
    clear: () => { setSelected(new Set()); last.current = null; },
    /** `ids` are the rows that can be ticked, in the order shown. */
    toggle: (ids: string[], id: string, checked: boolean, shift: boolean) => {
      setSelected(selectRows(selected, ids, id, checked, shift ? last.current : null));
      last.current = id;
    },
  };
}

export function RangeCheckbox({ id, ids, label, disabled, selection }: {
  id: string; ids: string[]; label: string; disabled?: boolean; selection: ReturnType<typeof useRowSelection>;
}) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      disabled={disabled}
      checked={selection.selected.has(id)}
      // Shift-clicking would also select the text in between.
      onMouseDown={(event) => { if (event.shiftKey) event.preventDefault(); }}
      onChange={(event) => selection.toggle(ids, id, event.target.checked, (event.nativeEvent as MouseEvent).shiftKey)}
    />
  );
}
