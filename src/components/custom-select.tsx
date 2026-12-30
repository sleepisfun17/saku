"use client";

import { Check, ChevronDown } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { EASE_EXIT, EASE_OUT } from "./motion";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import type { AccountPickerGroup } from "@/db/accountSidebar";
import { useLocale } from "@/i18n/client";

const unplacedStyle: CSSProperties = { position: "fixed", visibility: "hidden" };

export type SelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

export type SelectGroup = {
  label: string;
  options: SelectOption[];
};

export function accountSelectGroups(
  groups: AccountPickerGroup[],
  include?: (account: AccountPickerGroup["accounts"][number]) => boolean,
): SelectGroup[] {
  const result: SelectGroup[] = [];
  for (const group of groups) {
    const filtered = include ? group.accounts.filter(include) : group.accounts;
    if (filtered.length > 0) {
      result.push({
        label: group.label,
        options: filtered.map((account) => ({ value: account.id, label: account.name })),
      });
    }
  }
  return result;
}

export function CustomSelect({
  name,
  id: explicitId,
  value,
  defaultValue,
  onChange,
  options,
  groups,
  placeholder,
  ariaLabel,
  ariaDescribedBy,
  disabled = false,
  compact = false,
  align = "left",
  leadingIcon,
  className,
}: {
  name?: string;
  id?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  options?: SelectOption[];
  groups?: SelectGroup[];
  placeholder?: string;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  disabled?: boolean;
  compact?: boolean;
  align?: "left" | "right";
  leadingIcon?: ReactNode;
  className?: string;
}) {
  const text = useLocale().t.ui;
  const generatedId = useId();
  const triggerId = explicitId ?? generatedId;
  const listboxId = `${triggerId}-listbox`;

  const resolvedGroups = useMemo<SelectGroup[]>(() => {
    const list: SelectGroup[] = [];
    if (options && options.length > 0) {
      list.push({ label: "", options });
    }
    if (groups) {
      for (const group of groups) {
        if (group.options.length > 0) list.push(group);
      }
    }
    return list;
  }, [options, groups]);

  const flatOptions = useMemo(() => resolvedGroups.flatMap((group) => group.options), [resolvedGroups]);

  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState<string>(() => {
    if (defaultValue !== undefined) return defaultValue;
    return flatOptions.find((opt) => !opt.disabled)?.value ?? "";
  });

  const currentValue = isControlled ? value : internalValue;
  const selectedOption = flatOptions.find((opt) => opt.value === currentValue);

  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  // Out of the layout and invisible until placed, so the first open can't shift the trigger it measures.
  const [menuStyle, setMenuStyle] = useState<CSSProperties>(unplacedStyle);

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const typeaheadRef = useRef({ query: "", timer: 0 as number | undefined });

  // Highlight the selected option (or the first enabled one) whenever the menu opens or its options change.
  const [syncedMenu, setSyncedMenu] = useState({ open, currentValue, flatOptions });
  if (syncedMenu.open !== open || syncedMenu.currentValue !== currentValue || syncedMenu.flatOptions !== flatOptions) {
    setSyncedMenu({ open, currentValue, flatOptions });
    if (open) {
      const idx = flatOptions.findIndex((opt) => opt.value === currentValue && !opt.disabled);
      setActiveIndex(idx >= 0 ? idx : flatOptions.findIndex((opt) => !opt.disabled));
    }
  }

  useLayoutEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const menuHeight = Math.min(280, menuRef.current?.scrollHeight ?? 240);
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      const spaceAbove = rect.top - 8;
      const openUp = spaceBelow < Math.min(menuHeight, 180) && spaceAbove > spaceBelow;
      const minWidth = Math.max(rect.width, 160);
      const maxWidth = Math.min(340, window.innerWidth - 16);

      const style: CSSProperties = {
        position: "fixed",
        minWidth,
        maxWidth,
        maxHeight: Math.max(140, Math.min(280, (openUp ? spaceAbove : spaceBelow) - 4)),
        zIndex: 60,
      };

      if (openUp) {
        style.bottom = window.innerHeight - rect.top + 4;
      } else {
        style.top = rect.bottom + 4;
      }

      if (align === "right" || rect.left + minWidth > window.innerWidth - 8) {
        style.right = Math.max(8, window.innerWidth - rect.right);
      } else {
        style.left = Math.max(8, rect.left);
      }

      setMenuStyle(style);
    };

    updatePosition();
    const onScroll = (event: Event) => {
      if (menuRef.current && event.target instanceof Node && menuRef.current.contains(event.target)) return;
      setOpen(false);
    };
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", onScroll, true);
      setMenuStyle(unplacedStyle);
    };
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!rootRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    const menu = menuRef.current;
    const option = menu?.querySelector<HTMLElement>(".custom-select-option.active");
    if (!open || !menu || !option) return;
    if (option.offsetTop < menu.scrollTop) menu.scrollTop = option.offsetTop;
    else if (option.offsetTop + option.offsetHeight > menu.scrollTop + menu.clientHeight) {
      menu.scrollTop = option.offsetTop + option.offsetHeight - menu.clientHeight;
    }
  }, [open, activeIndex]);

  useEffect(() => () => window.clearTimeout(typeaheadRef.current.timer), []);

  const commit = (option: SelectOption) => {
    if (option.disabled) return;
    if (!isControlled) setInternalValue(option.value);
    onChange?.(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const moveActive = (delta: 1 | -1) => {
    if (flatOptions.length === 0) return;
    let next = activeIndex;
    for (let step = 0; step < flatOptions.length; step += 1) {
      next = (next + delta + flatOptions.length) % flatOptions.length;
      if (!flatOptions[next]?.disabled) {
        setActiveIndex(next);
        return;
      }
    }
  };

  const jumpEdge = (fromEnd: boolean) => {
    const index = fromEnd
      ? flatOptions.findLastIndex((opt) => !opt.disabled)
      : flatOptions.findIndex((opt) => !opt.disabled);
    if (index >= 0) setActiveIndex(index);
  };

  const findByPrefix = (char: string) => {
    const state = typeaheadRef.current;
    window.clearTimeout(state.timer);
    const sameRepeat = state.query.length === 1 && state.query === char;
    const nextQuery = sameRepeat ? char : `${state.query}${char}`;
    state.query = nextQuery;
    state.timer = window.setTimeout(() => { state.query = ""; }, 500);

    const start = open ? (sameRepeat ? activeIndex + 1 : Math.max(0, activeIndex)) : 0;
    const search = (prefix: string) => {
      for (let offset = 0; offset < flatOptions.length; offset += 1) {
        const index = (start + offset) % flatOptions.length;
        const opt = flatOptions[index];
        if (opt && !opt.disabled && opt.label.toLowerCase().startsWith(prefix)) return index;
      }
      return -1;
    };
    let found = search(nextQuery);
    if (found < 0 && nextQuery.length > 1) {
      state.query = char;
      found = search(char);
    }
    if (found >= 0) {
      if (open) setActiveIndex(found);
      else commit(flatOptions[found]!);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) setOpen(true);
      else moveActive(1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) setOpen(true);
      else moveActive(-1);
      return;
    }
    if (event.key === "Home" && open) {
      event.preventDefault();
      jumpEdge(false);
      return;
    }
    if (event.key === "End" && open) {
      event.preventDefault();
      jumpEdge(true);
      return;
    }
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && open) {
      event.preventDefault();
      const chosen = flatOptions[activeIndex];
      if (chosen && !chosen.disabled) commit(chosen);
      return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && event.key !== " ") {
      event.preventDefault();
      findByPrefix(event.key.toLowerCase());
    }
  };

  let runningIndex = -1;
  const activeOptionId = open && flatOptions[activeIndex] ? `${listboxId}-opt-${activeIndex}` : undefined;

  return (
    <div ref={rootRef} className={`custom-select ${compact ? "compact" : ""} ${open ? "is-open" : ""} ${className ?? ""}`}>
      {name && <input type="hidden" name={name} value={currentValue} />}
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={activeOptionId}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        disabled={disabled}
        className={`custom-select-trigger ${leadingIcon ? "has-icon" : ""} ${!selectedOption ? "is-placeholder" : ""}`}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
      >
        {leadingIcon && <span className="custom-select-icon">{leadingIcon}</span>}
        <span className="custom-select-label">{selectedOption ? selectedOption.label : placeholder ?? text.selectPlaceholder}</span>
        <ChevronDown size={15} className="custom-select-chevron" aria-hidden="true" />
      </button>

      <AnimatePresence>
        {open && !disabled && (
          <m.div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            className="custom-select-menu"
            style={menuStyle}
            initial={{ opacity: 0, scale: 0.96, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.16, ease: EASE_OUT } }}
            exit={{ opacity: 0, scale: 0.96, y: -4, transition: { duration: 0.11, ease: EASE_EXIT } }}
          >
          {resolvedGroups.length === 0 ? (
            <div className="custom-select-empty">{text.noOptions}</div>
          ) : (
            resolvedGroups.map((group, groupIndex) => (
              <div key={group.label || `group-${groupIndex}`} className="custom-select-group">
                {group.label && <div className="custom-select-group-label">{group.label}</div>}
                {group.options.map((option) => {
                  runningIndex += 1;
                  const idx = runningIndex;
                  const isActive = idx === activeIndex;
                  const isSelected = option.value === currentValue;
                  return (
                    <button
                      key={`${group.label}:${option.value}`}
                      id={`${listboxId}-opt-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={option.disabled}
                      className={`custom-select-option ${isActive ? "active" : ""} ${isSelected ? "selected" : ""}`}
                      onMouseDown={(event) => {
                        event.preventDefault();
                        // The ref read inside commit() only happens here, in an event handler, never during render.
                        // eslint-disable-next-line react-hooks/refs
                        commit(option);
                      }}
                      onMouseEnter={() => {
                        if (!option.disabled) setActiveIndex(idx);
                      }}
                    >
                      <span>{option.label}</span>
                      {isSelected && <Check size={14} className="custom-select-check" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </m.div>
      )}
      </AnimatePresence>
    </div>
  );
}
