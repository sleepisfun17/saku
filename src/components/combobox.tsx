"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from "react";
import { useLocale } from "@/i18n/client";

const unplacedStyle: CSSProperties = { position: "fixed", visibility: "hidden" };

export type ComboboxOption = { value: string; label: string; meta?: string; /** Listed only once its name is typed. */ searchOnly?: boolean };
export type ComboboxGroup = { label: string; options: ComboboxOption[] };

export function Combobox({
  value,
  displayValue,
  groups,
  onSelect,
  allowCreate = false,
  placeholder = "",
  ariaLabel,
  disabled = false,
  inputRef: externalRef,
  onKeyDownExtra,
  compact = false,
  id: explicitId,
}: {
  value: string;
  displayValue: string;
  groups: ComboboxGroup[];
  onSelect: (value: string, label: string) => void;
  allowCreate?: boolean;
  placeholder?: string;
  ariaLabel: string;
  disabled?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  onKeyDownExtra?: (event: KeyboardEvent<HTMLInputElement>) => void;
  compact?: boolean;
  id?: string;
}) {
  const { t } = useLocale();
  const generatedId = useId();
  const inputId = explicitId ?? generatedId;
  const listboxId = `${inputId}-listbox`;
  const internalRef = useRef<HTMLInputElement>(null);
  const inputRef = externalRef ?? internalRef;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(displayValue);
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>(unplacedStyle);

  // Re-sync the typed text with the selected label whenever the list closes or the label changes.
  const [syncedLabel, setSyncedLabel] = useState({ displayValue, open });
  if (syncedLabel.displayValue !== displayValue || syncedLabel.open !== open) {
    setSyncedLabel({ displayValue, open });
    if (!open) setQuery(displayValue);
  }

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || (open && query === displayValue)) {
      return groups
        .map((group) => ({ ...group, options: group.options.filter(({ searchOnly }) => !searchOnly) }))
        .filter((group) => group.options.length > 0);
    }
    return groups
      .map((group) => ({
        ...group,
        options: group.options.filter(
          (option) =>
            option.label.toLowerCase().includes(q) ||
            (!option.searchOnly && group.label.toLowerCase().includes(q)),
        ),
      }))
      .filter((group) => group.options.length > 0);
  }, [displayValue, groups, open, query]);

  const flatOptions = useMemo(() => filteredGroups.flatMap((group) => group.options), [filteredGroups]);

  const [syncedQuery, setSyncedQuery] = useState({ query, open });
  if (syncedQuery.query !== query || syncedQuery.open !== open) {
    setSyncedQuery({ query, open });
    // Opening the list starts at the current choice, so Enter keeps it.
    setActiveIndex(query === displayValue ? Math.max(0, flatOptions.findIndex((option) => option.value === value)) : 0);
  }

  const menuRef = useRef<HTMLDivElement>(null);
  const hovered = useRef(false);
  useLayoutEffect(() => {
    if (!open || disabled) return;
    const updatePosition = () => {
      const input = inputRef.current;
      if (!input) return;
      const rect = input.getBoundingClientRect();
      const menuHeight = Math.min(250, menuRef.current?.scrollHeight ?? 220);
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      const spaceAbove = rect.top - 8;
      const openUp = spaceBelow < Math.min(menuHeight, 160) && spaceAbove > spaceBelow;
      const minWidth = Math.max(rect.width, 160);
      const maxWidth = Math.min(320, window.innerWidth - 16);
      const style: CSSProperties = {
        position: "fixed",
        minWidth,
        maxWidth,
        maxHeight: Math.max(120, Math.min(250, (openUp ? spaceAbove : spaceBelow) - 4)),
        zIndex: 60,
      };
      if (openUp) style.bottom = window.innerHeight - rect.top + 3;
      else style.top = rect.bottom + 3;
      if (rect.left + minWidth > window.innerWidth - 8) {
        style.right = Math.max(8, window.innerWidth - rect.right);
      } else {
        style.left = Math.max(8, rect.left);
      }
      setMenuStyle(style);
    };
    updatePosition();
    const onScroll = (event: Event) => {
      if (menuRef.current && event.target instanceof Node && menuRef.current.contains(event.target)) return;
      updatePosition();
    };
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", onScroll, true);
      setMenuStyle(unplacedStyle);
    };
  }, [open, disabled, inputRef, flatOptions.length]);

  useEffect(() => {
    const menu = menuRef.current;
    const option = menu?.querySelector<HTMLElement>(".combobox-option.active");
    if (!open || !menu || !option || hovered.current) return;
    if (option.offsetTop < menu.scrollTop) menu.scrollTop = option.offsetTop;
    else if (option.offsetTop + option.offsetHeight > menu.scrollTop + menu.clientHeight) {
      menu.scrollTop = option.offsetTop + option.offsetHeight - menu.clientHeight;
    }
  }, [open, activeIndex]);

  const commitTextOrSelected = () => {
    const trimmed = query.trim();
    if (allowCreate) {
      if (!trimmed) {
        onSelect("", "");
        return;
      }
      const exact = groups
        .flatMap((g) => g.options)
        .find((option) => option.label.toLowerCase() === trimmed.toLowerCase());
      if (exact) {
        onSelect(exact.value, exact.label);
        setQuery(exact.label);
      } else {
        onSelect(`payee:${trimmed}`, trimmed);
        setQuery(trimmed);
      }
    } else {
      setQuery(displayValue);
    }
  };

  const selectOption = (option: ComboboxOption) => {
    onSelect(option.value, option.label);
    setQuery(option.label);
    setOpen(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    hovered.current = false;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
      } else if (flatOptions.length > 0) {
        setActiveIndex((prev) => (prev + 1) % flatOptions.length);
      }
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
      } else if (flatOptions.length > 0) {
        setActiveIndex((prev) => (prev - 1 + flatOptions.length) % flatOptions.length);
      }
      return;
    }
    if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        setQuery(displayValue);
        return;
      }
    }
    if (event.key === "Enter" && open) {
      event.preventDefault();
      const chosen = flatOptions[activeIndex];
      if (chosen) {
        selectOption(chosen);
      } else if (allowCreate) {
        commitTextOrSelected();
        setOpen(false);
      }
      return;
    }
    if (event.key === "Tab" && open) {
      const chosen = flatOptions[activeIndex];
      if (chosen && query.trim() !== "" && query !== displayValue) {
        selectOption(chosen);
      } else {
        commitTextOrSelected();
        setOpen(false);
      }
    }
    onKeyDownExtra?.(event);
  };

  let runningIndex = -1;
  const activeOptionId = open && flatOptions[activeIndex] ? `${listboxId}-opt-${activeIndex}` : undefined;
  return (
    <div className={`combobox ${compact ? "compact" : ""}`}>
      <input
        ref={inputRef}
        id={inputId}
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={activeOptionId}
        aria-autocomplete="list"
        autoComplete="off"
        disabled={disabled}
        placeholder={placeholder}
        value={open ? query : displayValue}
        onFocus={(event) => {
          setQuery(displayValue);
          setOpen(true);
          event.currentTarget.select();
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          if (!open) setOpen(true);
        }}
        onBlur={() => {
          setOpen(false);
          commitTextOrSelected();
        }}
        onKeyDown={handleKeyDown}
      />
      {open && !disabled && (
        <div ref={menuRef} className="combobox-menu" id={listboxId} role="listbox" aria-label={ariaLabel} style={menuStyle}>
          {filteredGroups.length === 0 ? (
            <div className="combobox-empty">
              {allowCreate && query.trim()
                ? `${t.common.pressEnterToUse} "${query.trim()}"`
                : t.common.noMatches}
            </div>
          ) : (
            filteredGroups.map((group) => (
              <div key={`${group.label}:${group.options[0]!.value}`} className="combobox-group">
                <div className="combobox-group-label">{group.label}</div>
                {group.options.map((option) => {
                  runningIndex += 1;
                  const idx = runningIndex;
                  const isActive = idx === activeIndex;
                  const isSelected = option.value === value;
                  return (
                    <button
                      key={`${group.label}:${option.value}`}
                      id={`${listboxId}-opt-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`combobox-option ${isActive ? "active" : ""} ${isSelected ? "selected" : ""}`}
                      onMouseDown={(event) => {
                        event.preventDefault();
                        selectOption(option);
                      }}
                      onMouseEnter={() => {
                        hovered.current = true;
                        setActiveIndex(idx);
                      }}
                    >
                      <span>{option.label}</span>
                      {option.meta && <small>{option.meta}</small>}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export function buildPayeeGroups({
  accounts,
  payees,
  currentAccountId,
  linkedAccountId,
  includeTransfers = true,
  labels,
}: {
  accounts: { id: string; name: string; closed: boolean }[];
  payees: { id: string; name: string; transferAccountId: string | null }[];
  currentAccountId: string;
  linkedAccountId?: string;
  includeTransfers?: boolean;
  labels?: { transfers: string; payees: string; transferPrefix: string };
}): ComboboxGroup[] {
  const transferPrefix = labels?.transferPrefix ?? "Transfer";
  const transferOptions = includeTransfers
    ? accounts
        .filter((account) => account.id !== currentAccountId && (!account.closed || account.id === linkedAccountId))
        .map((account) => ({
          value: `transfer:${account.id}`,
          label: `${transferPrefix} · ${account.name}`,
        }))
    : [];

  const seenPayees = new Set<string>();
  const payeeOptions: ComboboxOption[] = [];
  for (const payee of payees) {
    if (payee.transferAccountId) continue;
    const label = payee.name.trim();
    if (!label) continue;
    const normalized = label.toLowerCase();
    if (seenPayees.has(normalized)) continue;
    seenPayees.add(normalized);
    payeeOptions.push({
      value: `payee:${label}`,
      label,
    });
  }

  const groups: ComboboxGroup[] = [];
  if (transferOptions.length > 0) {
    groups.push({ label: labels?.transfers ?? "Transfers", options: transferOptions });
  }
  if (payeeOptions.length > 0) {
    groups.push({ label: labels?.payees ?? "Payees", options: payeeOptions });
  }
  return groups;
}

export function buildCategoryGroups({
  categories,
  categoryGroups,
  selectedCategoryId,
  allowSplit = true,
  labels,
}: {
  categories: { id: string; groupId: string; name: string; hidden: boolean }[];
  categoryGroups: { id: string; name: string; hidden: boolean }[];
  selectedCategoryId?: string | null;
  allowSplit?: boolean;
  labels?: { options: string; split: string; uncategorized: string };
}): ComboboxGroup[] {
  const groups: ComboboxGroup[] = [];
  const optionsLabel = labels?.options ?? "Options";
  groups.push({ label: optionsLabel, options: [{ value: "", label: labels?.uncategorized ?? "Uncategorized" }] });

  const byGroup = new Map<string, ComboboxOption[]>();
  for (const category of categories) {
    if (category.hidden && category.id !== selectedCategoryId) continue;
    const list = byGroup.get(category.groupId) ?? [];
    list.push({ value: category.id, label: category.name });
    byGroup.set(category.groupId, list);
  }

  for (const group of categoryGroups) {
    const options = byGroup.get(group.id);
    if (!options || options.length === 0) continue;
    if (group.hidden && !options.some((opt) => opt.value === selectedCategoryId)) continue;
    groups.push({ label: group.name, options });
  }
  // Splitting has its own button; typing "split" here still finds it.
  if (allowSplit) {
    groups.push({ label: optionsLabel, options: [{ value: "__split__", label: labels?.split ?? "Split transaction", searchOnly: true }] });
  }
  return groups;
}
