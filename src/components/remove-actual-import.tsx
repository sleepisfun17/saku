"use client";

import { readUploadResponse } from "./upload-response";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { previewActualRemoval } from "@/db/removeActualImport";
import { Field } from "./forms";

type Preview = ReturnType<typeof previewActualRemoval>;
const labels: Record<keyof Preview["counts"], string> = {
  transactions: "Transactions", allocations: "Budget allocations", references: "Allocation references",
  accounts: "Accounts", categories: "Categories", groups: "Category groups", payees: "Payees", rolloverSettings: "Imported rollover settings",
};

export function RemoveActualImport() {
  const router = useRouter();
  const [preview, setPreview] = useState<Preview>();
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState<"preview" | "remove">();
  const [error, setError] = useState("");
  const [removed, setRemoved] = useState(false);
  const entries = (Object.keys(labels) as (keyof typeof labels)[]).flatMap((key) => {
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
      const data = await readUploadResponse(response, "The removal could not be completed.");
      if (operation === "preview") setPreview(data as Preview);
      else {
        setPreview(undefined);
        setRemoved(true);
        router.refresh();
      }
    } catch (failure) {
      setPreview(undefined);
      setError(failure instanceof Error ? failure.message : "The removal could not be completed.");
    } finally {
      setBusy(undefined);
    }
  }

  return <section className="panel import-panel" aria-labelledby="remove-actual-heading">
    <header className="panel-header"><div><h2 id="remove-actual-heading">Remove Actual import</h2>
      <p>Remove imported data before starting a fresh import.</p></div>
      <button className="button secondary" type="button" disabled={Boolean(busy)} onClick={() => void submit("preview")}>
        {busy === "preview" ? "Preparing preview…" : "Preview removal"}
      </button>
    </header>
    {(preview || error || removed) && <div className="panel-body form-stack">
      {error && <p className="form-error" role="alert">{error}</p>}
      {removed && <p className="form-success" role="status">Actual import data removed. You can now import a new backup.</p>}
      {entries.length > 0 && <table className="import-table">
        <thead><tr><th scope="col">Imported data</th><th scope="col">Remove</th><th scope="col">Keep for Saku</th></tr></thead>
        <tbody>{entries.map(({ key, remove, keep }) => <tr key={key}>
          <th scope="row">{labels[key]}</th><td className="number">{remove}</td><td className="number">{keep}</td>
        </tr>)}</tbody>
      </table>}
      {preview && !hasRemovals && <p className="muted" role="status">There is no removable Actual data in this budget.</p>}
      {hasRemovals && <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void submit("remove"); }}>
        <p className="form-error">Balances will recalculate. Edits saved directly on rows marked for removal are deleted with those rows.</p>
        <p><a className="text-link" href="/api/backup" download>Download a Saku backup</a> before removing the import.</p>
        <Field label="Type DELETE ACTUAL to confirm"><input value={confirmation} autoComplete="off" disabled={Boolean(busy)}
          onChange={(event) => setConfirmation(event.target.value)} required /></Field>
        <div className="form-footer"><button className="button danger" type="submit" disabled={Boolean(busy) || confirmation !== "DELETE ACTUAL"}>
          {busy === "remove" ? "Removing…" : "Remove Actual data"}
        </button></div>
      </form>}
    </div>}
  </section>;
}
