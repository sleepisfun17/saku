"use client";

import { startTransition, useActionState, useState, type PointerEventHandler } from "react";
import { m } from "motion/react";
import { ChevronDown, ChevronUp, GripVertical, Pencil, Plus, Trash2 } from "lucide-react";
import { applyChange, type FormState } from "@/app/actions";
import { Field, FormModal } from "./forms";
import { CustomSelect } from "./custom-select";
import { useAccountSortDrag } from "./account-sort-drag";

type Entry = { id: string; name: string };
type AccountLayout = { groups: (Entry & { accounts: Entry[] })[]; ungrouped: Entry[] };
type Direction = "up" | "down";

function DragHandle({ label, start }: { label: string; start: PointerEventHandler<HTMLSpanElement> }) {
  return <span className="organizer-grip" aria-hidden="true" title={`Drag ${label}`} onPointerDown={start}><GripVertical size={17} /></span>;
}

function OrderButtons({ label, index, length, move }: { label: string; index: number; length: number; move: (direction: Direction) => void }) {
  return <div className="account-order-buttons">
    <button type="button" className="icon-button" aria-label={`Move ${label} up`} title={`Move ${label} up`} disabled={index === 0}
      onClick={() => move("up")}><ChevronUp size={18} /></button>
    <button type="button" className="icon-button" aria-label={`Move ${label} down`} title={`Move ${label} down`} disabled={index === length - 1}
      onClick={() => move("down")}><ChevronDown size={18} /></button>
  </div>;
}

function Organizer({ layout }: { layout: AccountLayout }) {
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editedName, setEditedName] = useState("");
  const [state, submit, pending] = useActionState<FormState, FormData>(async (previous, form) => {
    const result = await applyChange(previous, form);
    if (result.success && form.get("operation") === "sidebar-group-create") setNewName("");
    if (result.success && form.get("operation") === "sidebar-group-rename") setEditingId(null);
    return result;
  }, {});

  function change(operation: string, fields: Record<string, string>) {
    if (pending) return;
    const form = new FormData();
    form.set("operation", operation);
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    startTransition(() => submit(form));
  }

  const drag = useAccountSortDrag((item, target) => {
    const after = String(target.position === "after");
    if (item.kind === "group") change("sidebar-group-drop", { id: item.id, targetId: target.groupId, after });
    else change("sidebar-account-drop", { id: item.id, groupId: target.groupId, targetId: target.accountId ?? "", after });
  });
  const dragging = drag.preview?.item;
  const target = drag.preview?.target;
  function groupDrop(id: string) {
    if (target?.groupId === id && (dragging?.kind === "group" || target.position === "inside")) return target.position;
  }

  function accountRows(accounts: Entry[], groupId: string) {
    return <ul className="organizer-entries">
      {accounts.map((account, index) => <m.li layout key={account.id} data-organizer-account={account.id}
        data-dragging={dragging?.kind === "account" && dragging.id === account.id ? "true" : undefined}
        data-drop={target?.accountId === account.id ? target.position : undefined}>
        <div className="organizer-account-label">
          <DragHandle label={account.name} start={(event) => { if (!pending) drag.start(event, { ...account, kind: "account" }); }} />
          <span className="organizer-account-name">{account.name}</span>
        </div>
        <CustomSelect compact ariaLabel={`Group for ${account.name}`} value={groupId}
          options={[{ value: "", label: "No group" }, ...layout.groups.map((group) => ({ value: group.id, label: group.name }))]}
          onChange={(nextGroupId) => change("sidebar-account-group", { id: account.id, groupId: nextGroupId })} />
        <OrderButtons label={account.name} index={index} length={accounts.length}
          move={(direction) => change("sidebar-account-move", { id: account.id, direction })} />
      </m.li>)}
    </ul>;
  }

  return <fieldset className="form-stack account-organizer" disabled={pending} aria-busy={pending} {...drag.handlers}>
    <p className="muted">Drag the handles to move accounts and groups. You can also use the arrows or the group menus.</p>
    <form className="organizer-name-form" onSubmit={(event) => { event.preventDefault(); change("sidebar-group-create", { name: newName }); }}>
      <Field label="New group name"><input value={newName} maxLength={48} required onChange={(event) => setNewName(event.target.value)} /></Field>
      <button type="submit" className="button primary"><Plus size={16} /> Add group</button>
    </form>
    {state.error && <p className="form-error" role="alert">{state.error}</p>}
    <div aria-live="polite" className="sr-only">{pending ? "Saving account order" : state.success ? "Account layout saved" : ""}</div>
    {layout.groups.map((group, index) => <m.section layout className="organizer-group" key={group.id} aria-label={`Group ${group.name}`}
      data-organizer-group={group.id} data-drop={groupDrop(group.id)}
      data-dragging={dragging?.kind === "group" && dragging.id === group.id ? "true" : undefined}>
      <div className="organizer-group-heading">
        <div className="organizer-group-title">
          <DragHandle label={`group ${group.name}`} start={(event) => { if (!pending) drag.start(event, { id: group.id, name: group.name, kind: "group" }); }} />
          {editingId === group.id ? <form className="organizer-name-form" onSubmit={(event) => {
            event.preventDefault(); change("sidebar-group-rename", { id: group.id, name: editedName });
          }}>
            <input aria-label={`Rename ${group.name}`} value={editedName} maxLength={48} required autoFocus onChange={(event) => setEditedName(event.target.value)} />
            <button type="submit" className="button primary">Save name</button>
            <button type="button" className="button secondary" onClick={() => setEditingId(null)}>Cancel</button>
          </form> : <h3>{group.name}</h3>}
        </div>
        <div className="organizer-group-actions">
          <button type="button" className="icon-button" aria-label={`Rename group ${group.name}`} title="Rename group" onClick={() => {
            setEditingId(group.id); setEditedName(group.name);
          }}><Pencil size={16} /></button>
          <OrderButtons label={`group ${group.name}`} index={index} length={layout.groups.length}
            move={(direction) => change("sidebar-group-move", { id: group.id, direction })} />
          <button type="button" className="icon-button" aria-label={`Remove group ${group.name}`} title="Remove group and move its accounts to Ungrouped"
            onClick={() => change("sidebar-group-remove", { id: group.id })}><Trash2 size={16} /></button>
        </div>
      </div>
      {group.accounts.length ? accountRows(group.accounts, group.id) : <p className="organizer-empty muted">Drop an account here</p>}
    </m.section>)}
    {(layout.ungrouped.length > 0 || layout.groups.length > 0) && <section className="organizer-group" aria-label="Ungrouped accounts"
      data-organizer-group="" data-drop={groupDrop("")}>
      <div className="organizer-group-heading"><h3>Ungrouped</h3></div>
      {layout.ungrouped.length ? accountRows(layout.ungrouped, "") : <p className="organizer-empty muted">Drop an account here</p>}
    </section>}
    {drag.preview && <div className="organizer-drag-preview" aria-hidden="true" style={{
      left: Math.max(4, Math.min(drag.preview.point.x + 12, window.innerWidth - 168)), top: Math.max(4, drag.preview.point.y - 36),
    }}>{drag.preview.item.name}</div>}
  </fieldset>;
}

export function AccountOrganizer({ layout }: { layout: AccountLayout }) {
  return <FormModal className="button secondary" title="Organize accounts" trigger="Organize accounts">
    {() => <Organizer layout={layout} />}
  </FormModal>;
}
