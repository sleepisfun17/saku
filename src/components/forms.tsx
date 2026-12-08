"use client";

import { Children, cloneElement, isValidElement, startTransition, useActionState, useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { X } from "lucide-react";
import { applyChange, type FormState } from "@/app/actions";
import { useLocale } from "@/i18n/client";
import { DateField } from "./date-field";

export function ActionForm({ operation, children, label, onSuccess, className, embedded = false }: {
  operation: string; children: ReactNode; label?: string; onSuccess?: () => void; className?: string; embedded?: boolean;
}) {
  const { t } = useLocale();
  const [state, action, pending] = useActionState<FormState, FormData>(applyChange, {});
  useEffect(() => { if (state.success) onSuccess?.(); }, [state, onSuccess]);
  return <form className={className ?? "form-stack"} onSubmit={(event) => {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  }}>
    <input type="hidden" name="operation" value={operation} />
    {children}
    {state.error && <p className="form-error" role="alert">{state.error}</p>}
    {state.success && !onSuccess && !embedded && <p className="form-success" role="status">{state.message ?? t.common.saved}</p>}
    {!embedded && <div className="form-footer"><button className="button primary" type="submit" disabled={pending}>{pending ? t.common.saving : (label ?? t.common.save)}</button></div>}
  </form>;
}

export function Field({ label, children, hint, help }: { label: string; children: ReactNode; hint?: string; help?: ReactNode }) {
  const id = useId();
  const hintId = `${id}-hint`;
  return <div className="field">{help ? <span className="field-label"><label htmlFor={id}>{label}</label>{help}</span> : <label htmlFor={id}>{label}</label>}
    {Children.map(children, (child) => {
      if (!isValidElement<{ type?: string; id?: string; "aria-describedby"?: string; ariaDescribedBy?: string }>(child)) return child;
      if (typeof child.type === "string" && ["input", "select", "textarea"].includes(child.type) && child.props.type !== "hidden") {
        return cloneElement(child, { id, "aria-describedby": hint ? hintId : undefined });
      }
      if (child.type === DateField) return cloneElement(child, { id, ariaDescribedBy: hint ? hintId : undefined });
      if (typeof child.type === "function" && (child.type as { name?: string }).name === "CustomSelect") {
        return cloneElement(child, { id, ariaDescribedBy: hint ? hintId : undefined });
      }
      return child;
    })}
    {hint && <small id={hintId}>{hint}</small>}
  </div>;
}

export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const { t } = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="dialog" aria-label={title} onCancel={onClose}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="dialog-content">
      <header><h2>{title}</h2><button type="button" className="icon-button" aria-label={t.common.closeDialog} onClick={onClose}><X size={20} /></button></header>
      {children}
    </div>
  </dialog>;
}

export function FormModal({ title, trigger, children, ...button }: {
  title: string; trigger: ReactNode; children: (close: () => void) => ReactNode;
} & Omit<ComponentProps<"button">, "children" | "onClick">) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return <><button type="button" {...button} onClick={() => setOpen(true)}>{trigger}</button>
    {open && <Modal title={title} onClose={close}>{children(close)}</Modal>}</>;
}
