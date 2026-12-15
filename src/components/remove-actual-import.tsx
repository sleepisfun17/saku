"use client";

import { readUploadResponse } from "./upload-response";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { previewActualRemoval } from "@/db/removeActualImport";
import { Field } from "./forms";
import { useLocale } from "@/i18n/client";

type Preview = ReturnType<typeof previewActualRemoval>;
const labelKeys = {
  transactions: "transactions", allocations: "allocations", references: "referencesLabel",
  accounts: "accounts", categories: "categories", groups: "groups", payees: "payees", rolloverSettings: "rolloverSettings",
} as const satisfies Record<keyof Preview["counts"], string>;

export function RemoveActualImport() {
  const router = useRouter();
  const text = useLocale().t.actualImport;
  const [preview, setPreview] = useState<Preview>();
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState<"preview" | "remove">();
  const [error, setError] = useState("");
  const [removed, setRemoved] = useState(false);
  const entries = (Object.keys(labelKeys) as (keyof typeof labelKeys)[]).flatMap((key) => {
    const counts = preview?.counts[key];
    return counts && (counts.remove > 0 || counts.keep > 0) ? [{ key, ...counts }] : [];
  });
  const hasRemovals = entries.some(({ remove }) => remove > 0);

  async function submit(operation: "preview" | "remove") {
    if (busy || (operation === "remove" && (!hasRemovals || confirmation !== "DELETE ACTUAL"))) return;
    setBusy(operation);
    setError("");
    setRemoved(false);
    setConfirmation("");
    try {
      const response = await fetch("/api/import/remove", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation, token: preview?.token, confirmation }),
      });
      const data = await readUploadResponse(response, text.removeFailed);
      if (operation === "preview") setPreview(data as Preview);
      else {
        setPreview(undefined);
        setRemoved(true);
        router.refresh();
      }
    } catch (failure) {
      setPreview(undefined);
      setError(failure instanceof Error ? failure.message : text.removeFailed);
    } finally {
      setBusy(undefined);
    }
  }

  return <section className="panel import-panel" aria-labelledby="remove-actual-heading">
    <header className="panel-header"><div><h2 id="remove-actual-heading">{text.removeTitle}</h2>
      <p>{text.removeIntro}</p></div>
      <button className="button secondary" type="button" disabled={Boolean(busy)} onClick={() => void submit("preview")}>
        {busy === "preview" ? text.preparing : text.previewRemoval}
      </button>
    </header>
    {(preview || error || removed) && <div className="panel-body form-stack">
      {error && <p className="form-error" role="alert">{error}</p>}
      {removed && <p className="form-success" role="status">{text.removed}</p>}
      {entries.length > 0 && <table className="import-table">
        <thead><tr><th scope="col">{text.importedData}</th><th scope="col">{text.remove}</th><th scope="col">{text.keep}</th></tr></thead>
        <tbody>{entries.map(({ key, remove, keep }) => <tr key={key}>
          <th scope="row">{text[labelKeys[key]]}</th><td className="number">{remove}</td><td className="number">{keep}</td>
        </tr>)}</tbody>
      </table>}
      {preview && !hasRemovals && <p className="muted" role="status">{text.nothing}</p>}
      {hasRemovals && <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void submit("remove"); }}>
        <p className="form-error">{text.warning}</p>
        <p><a className="text-link" href="/api/backup" download>{text.download}</a> {text.beforeRemoving}</p>
        <Field label={text.confirmLabel}><input value={confirmation} autoComplete="off" disabled={Boolean(busy)}
          onChange={(event) => setConfirmation(event.target.value)} required /></Field>
        <div className="form-footer"><button className="button danger" type="submit" disabled={Boolean(busy) || confirmation !== "DELETE ACTUAL"}>
          {busy === "remove" ? text.removing : text.removeData}
        </button></div>
      </form>}
    </div>}
  </section>;
}
