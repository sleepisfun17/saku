"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

/** A column at least this wide is comfortable to read, so the note only grows taller and covers nothing. */
const readableWidth = 240;

function fit(element: HTMLTextAreaElement, inTable: boolean) {
  // In a table the note opens up only while it is being edited.
  if (inTable && document.activeElement !== element) return;
  const { style } = element;
  // A scrollbar would narrow the text while it is measured.
  style.overflowY = "hidden";
  style.height = "auto";
  if (inTable) {
    style.width = "";
    if (element.offsetWidth < readableWidth && element.scrollHeight > element.clientHeight + 2) style.width = "max(100%, 380px)";
  }
  style.height = `${element.scrollHeight + element.offsetHeight - element.clientHeight}px`;
  style.overflowY = "";
}

/** A one-line field that grows, so a long note can be read and edited in full. Enter saves it like any other field. */
export function NotesInput({ id, value, onChange, placeholder, ariaLabel, inTable = false }: {
  /** `Field` sets this to connect its label. */
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel?: string;
  /** Spreads over the columns beside it while in use, if its own is narrow. The table row handles Enter; elsewhere the form does. */
  inTable?: boolean;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (field.current) fit(field.current, inTable);
  }, [value, inTable]);
  // A dialog has no size until it opens, and turning a phone changes how the text wraps.
  useEffect(() => {
    const element = field.current;
    if (!element || inTable || typeof ResizeObserver === "undefined") return;
    let width = element.offsetWidth;
    const observer = new ResizeObserver(() => {
      if (element.offsetWidth === width) return;
      width = element.offsetWidth;
      fit(element, false);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [inTable]);
  return (
    <textarea
      ref={field}
      id={id}
      className="notes-input"
      rows={1}
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={value}
      onChange={(event) => onChange(event.target.value.replace(/\s*\n\s*/g, " "))}
      onFocus={(event) => fit(event.currentTarget, inTable)}
      // Only the width goes back. A change in height would move the button being clicked.
      onBlur={(event) => { event.currentTarget.style.width = ""; }}
      onKeyDown={(event) => {
        if (inTable || event.key !== "Enter" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.currentTarget.form?.requestSubmit();
      }}
    />
  );
}
