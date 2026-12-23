"use client";

import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { EASE_EXIT, EASE_OUT } from "./motion";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { shiftDate, shiftMonth } from "@/domain/cycleEngine";
import { formatDate, parseDateInput, type DateFormat } from "@/domain/dateFormat";
import { useLocale } from "@/i18n/client";
import { format } from "@/i18n/errors";

const exampleDate = "2026-12-08";
const popoverWidth = 272;
const unplacedStyle: CSSProperties = { position: "fixed", visibility: "hidden" };

function browserToday() {
  const now = new Date();
  return `${String(now.getFullYear()).padStart(4, "0")}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function clamp(iso: string, min?: string, max?: string) {
  if (min && iso < min) return min;
  if (max && iso > max) return max;
  return iso;
}

function daysInMonth(nominalMonth: string) {
  const [year, month] = nominalMonth.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function moveMonths(iso: string, months: number) {
  const month = shiftMonth(iso.slice(0, 7), months);
  return `${month}-${String(Math.min(Number(iso.slice(8)), daysInMonth(month))).padStart(2, "0")}`;
}

/**
 * Text date input that follows the configured display format and also accepts digits only (e.g. 20261208).
 * Stores and emits ISO `YYYY-MM-DD`; a hidden input named `name` carries the ISO value into forms.
 * Controlled with `value`/`onChange(iso)` (iso is "" while the text is empty or not a valid date) or
 * uncontrolled with `defaultValue`. With the "locale" display format the field itself is typed as yyyy/MM/dd.
 */
export function DateField({ name, id, value, defaultValue = "", onChange, required, min, max, disabled, ariaLabel, ariaDescribedBy, className }: {
  name?: string; id?: string; value?: string; defaultValue?: string; onChange?: (iso: string) => void;
  required?: boolean; min?: string; max?: string; disabled?: boolean; ariaLabel?: string; ariaDescribedBy?: string; className?: string;
}) {
  const { locale, t, dateFormat } = useLocale();
  const inputFormat: Exclude<DateFormat, "locale"> = dateFormat === "locale" ? "yyyy/MM/dd" : dateFormat;
  const controlled = value !== undefined;
  const [text, setText] = useState(() => { const initial = controlled ? value : defaultValue; return initial ? formatDate(initial, inputFormat) : ""; });
  const [touched, setTouched] = useState(false);
  const [open, setOpen] = useState(false);
  const [focusIso, setFocusIso] = useState("");
  const [today, setToday] = useState("");
  // Out of the layout and invisible until placed, so the first open can't shift the input it measures.
  const [popoverStyle, setPopoverStyle] = useState<CSSProperties>(unplacedStyle);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const generatedId = useId();
  const inputId = id ?? generatedId;

  const iso = parseDateInput(text, inputFormat) ?? "";
  // Follow external value changes and display-format changes without clobbering text that already means the same date.
  const [synced, setSynced] = useState({ value, format: inputFormat });
  if (synced.format !== inputFormat || (controlled && synced.value !== value)) {
    const current = parseDateInput(text, synced.format) ?? "";
    setSynced({ value, format: inputFormat });
    if (synced.format !== inputFormat) { if (current) setText(formatDate(current, inputFormat)); }
    else if (value !== current) setText(value ? formatDate(value, inputFormat) : "");
  }

  const example = formatDate(exampleDate, inputFormat);
  let message = "";
  if (text.trim()) {
    if (!iso) message = format(t.dateField.invalid, { example });
    else if (min && iso < min) message = format(t.dateField.beforeMin, { date: formatDate(min, inputFormat) });
    else if (max && iso > max) message = format(t.dateField.afterMax, { date: formatDate(max, inputFormat) });
  }
  useEffect(() => { inputRef.current?.setCustomValidity(message); }, [message]);

  const update = (next: string) => {
    setText(next);
    const nextIso = parseDateInput(next, inputFormat) ?? "";
    if (nextIso !== iso) onChange?.(nextIso);
  };
  const commit = () => {
    setTouched(true);
    if (iso) setText(formatDate(iso, inputFormat));
  };
  const choose = (next: string) => {
    setText(formatDate(next, inputFormat));
    if (next !== iso) onChange?.(next);
    setTouched(true);
    setOpen(false);
    inputRef.current?.focus();
  };
  const openCalendar = () => {
    if (disabled) return;
    const current = browserToday();
    setToday(current);
    setFocusIso(clamp(iso || current, min, max));
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = inputRef.current?.getBoundingClientRect();
      if (!rect) return;
      const height = popoverRef.current?.offsetHeight ?? 300;
      const openUp = window.innerHeight - rect.bottom - 8 < height && rect.top - 8 > window.innerHeight - rect.bottom - 8;
      setPopoverStyle({
        position: "fixed", zIndex: 60, width: popoverWidth,
        ...(openUp ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
        left: Math.max(8, Math.min(rect.left, window.innerWidth - popoverWidth - 8)),
      });
    };
    place();
    const onScroll = (event: Event) => {
      if (popoverRef.current && event.target instanceof Node && popoverRef.current.contains(event.target)) return;
      setOpen(false);
    };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll, true);
      setPopoverStyle(unplacedStyle);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node | null)) setOpen(false); };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // The calendar is still hidden until its first painted frame, and a hidden button can't take focus.
    const frame = requestAnimationFrame(() => popoverRef.current?.querySelector<HTMLButtonElement>(`button[data-iso="${focusIso}"]`)?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open, focusIso]);

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" && event.altKey) {
      event.preventDefault();
      openCalendar();
    } else if (event.key === "Enter" && !open) {
      commit();
      // Invalid text must not submit the surrounding form or inline row; valid text is already emitted via onChange.
      if (message) { event.preventDefault(); inputRef.current?.reportValidity(); }
    }
  };

  const handlePopoverKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab") { setOpen(false); inputRef.current?.focus(); return; }
    // Keep key presses inside the calendar from reaching row-level handlers (Enter submits, Escape closes the row).
    if (event.key === "Escape") return;
    event.stopPropagation();
    const moves: Record<string, () => string> = {
      ArrowLeft: () => shiftDate(focusIso, -1), ArrowRight: () => shiftDate(focusIso, 1),
      ArrowUp: () => shiftDate(focusIso, -7), ArrowDown: () => shiftDate(focusIso, 7),
      PageUp: () => moveMonths(focusIso, event.shiftKey ? -12 : -1), PageDown: () => moveMonths(focusIso, event.shiftKey ? 12 : 1),
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    setFocusIso(clamp(move(), min, max));
  };

  const month = focusIso.slice(0, 7);
  const tag = locale === "id" ? "id-ID" : "en-US";
  const firstWeekday = locale === "id" ? 1 : 0;
  const weekdays = Array.from({ length: 7 }, (_, index) =>
    new Intl.DateTimeFormat(tag, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 7 + firstWeekday + index))));
  const calendarCells = open ? (() => {
    const offset = (new Date(`${month}-01T00:00:00Z`).getUTCDay() - firstWeekday + 7) % 7;
    return [...Array<null>(offset).fill(null), ...Array.from({ length: daysInMonth(month) }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`)];
  })() : [];
  const monthTitle = open ? new Intl.DateTimeFormat(tag, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`)) : "";
  const dayLabel = (day: string) => new Intl.DateTimeFormat(tag, { dateStyle: "full", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-${String(daysInMonth(month || "2000-01")).padStart(2, "0")}`;

  return <div ref={rootRef} className={`date-field ${open ? "is-open" : ""} ${className ?? ""}`} onKeyDown={(event) => {
    // Wherever focus sits inside the field, Escape closes the calendar and not the dialog around it.
    if (event.key !== "Escape" || !open) return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
    inputRef.current?.focus();
  }}>
    {name && <input type="hidden" name={name} value={iso} />}
    <input ref={inputRef} id={inputId} type="text" inputMode="numeric" autoComplete="off" spellCheck={false}
      className="date-field-input" value={text} placeholder={inputFormat} required={required} disabled={disabled}
      aria-label={ariaLabel} aria-describedby={ariaDescribedBy} aria-invalid={touched && message ? true : undefined}
      title={message || undefined}
      onChange={(event) => update(event.target.value)} onBlur={commit} onKeyDown={handleInputKeyDown} />
    <button type="button" className="date-field-button" tabIndex={-1} disabled={disabled} aria-label={t.dateField.openCalendar}
      aria-haspopup="dialog" aria-expanded={open} onClick={() => (open ? (setOpen(false), inputRef.current?.focus()) : openCalendar())}>
      <CalendarDays size={15} aria-hidden="true" />
    </button>
    <AnimatePresence>
      {open && <m.div ref={popoverRef} className="date-popover" role="dialog" aria-label={t.dateField.calendar} style={popoverStyle} onKeyDown={handlePopoverKeyDown}
        initial={{ opacity: 0, scale: 0.96, y: -4 }}
        animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.16, ease: EASE_OUT } }}
        exit={{ opacity: 0, scale: 0.96, y: -4, transition: { duration: 0.11, ease: EASE_EXIT } }}>
      <div className="date-popover-header">
        <button type="button" className="icon-button" aria-label={t.dateField.previousMonth} disabled={Boolean(min && monthStart <= min)}
          onClick={() => setFocusIso(clamp(moveMonths(focusIso, -1), min, max))}><ChevronLeft size={16} /></button>
        <strong aria-live="polite">{monthTitle}</strong>
        <button type="button" className="icon-button" aria-label={t.dateField.nextMonth} disabled={Boolean(max && monthEnd >= max)}
          onClick={() => setFocusIso(clamp(moveMonths(focusIso, 1), min, max))}><ChevronRight size={16} /></button>
      </div>
      <div className="date-grid" role="grid" aria-label={monthTitle}>
        {weekdays.map((weekday) => <span key={weekday} className="date-weekday" role="columnheader">{weekday}</span>)}
        {calendarCells.map((day, index) => day === null ? <span key={`blank-${index}`} /> :
          <button key={day} type="button" data-iso={day} role="gridcell" tabIndex={day === focusIso ? 0 : -1} aria-label={dayLabel(day)} aria-selected={day === iso}
            disabled={Boolean((min && day < min) || (max && day > max))}
            className={`date-day ${day === iso ? "selected" : ""} ${day === today ? "today" : ""}`}
            onClick={() => choose(day)}>{Number(day.slice(8))}</button>)}
      </div>
    </m.div>}
    </AnimatePresence>
  </div>;
}
