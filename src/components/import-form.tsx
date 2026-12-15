"use client";

import { readUploadResponse } from "./upload-response";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileUp } from "lucide-react";
import type { previewActualImport, commitActualImport } from "@/db/actualImport";

type Preview = ReturnType<typeof previewActualImport> & { digest: string };
type Result = ReturnType<typeof commitActualImport>;
const labels = { accounts: "Accounts", categoryGroups: "Category groups", categories: "Categories", payees: "Payees", transactions: "Transactions", allocations: "Budget allocations" } as const;

export function ImportForm({ file: controlledFile, onFileChange }: { file?: File | null; onFileChange?: (file: File | null) => void } = {}) {
  const router = useRouter();
  const [internalFile, setInternalFile] = useState<File | null>(null);
  const file = controlledFile !== undefined ? controlledFile : internalFile;
  const setFile = (next: File | null) => {
    setInternalFile(next);
    onFileChange?.(next);
  };
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const allocationReferences = preview?.allocationReferences;

  async function upload(operation: "preview" | "commit") {
    if (!file) return;
    setBusy(operation);
    setError("");
    try {
      const form = new FormData();
      form.set("backup", file);
      form.set("operation", operation);
      if (operation === "commit" && preview) {
        form.set("digest", preview.digest);
        form.set("decimals", String(preview.currencyDecimals));
      }
      const response = await fetch("/api/import", { method: "POST", body: form });
      const data = await readUploadResponse(response, "The backup could not be read.");
      if (operation === "preview") { setPreview(data as Preview); setResult(null); }
      else { setResult(data as Result); router.refresh(); }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The backup could not be imported.");
    } finally {
      setBusy("");
    }
  }

  return <>
    <section className="panel import-panel"><header className="panel-header"><div><h2>Actual Budget backup</h2><p>Use an exported ZIP that contains db.sqlite and metadata.json.</p></div></header>
      <form className="panel-body form-stack" onSubmit={(event) => { event.preventDefault(); void upload("preview"); }}>
        <label className="upload-box"><span className="metric-icon lavender"><FileUp size={20} /></span>
          <span><strong>{file?.name ?? "Choose an Actual Budget ZIP"}</strong><small>ZIP files up to 100 MB</small></span>
          <input aria-label="Actual Budget ZIP" type="file" accept=".zip,application/zip" disabled={Boolean(busy)}
            onChange={(event) => { setFile(event.target.files?.[0] ?? null); setPreview(null); setResult(null); setError(""); }} required />
        </label>
        <div className="form-footer"><button className="button primary" type="submit" disabled={!file || Boolean(busy)}>{busy === "preview" ? "Reading backup…" : "Preview backup"}</button></div>
        {error && <p className="form-error" role="alert">{error}</p>}
      </form>
    </section>
    {preview && <section className="panel import-panel"><header className="panel-header"><div><h2>{preview.name}</h2><p>Import preview</p></div></header>
      <div className="panel-body form-stack">
        <table className="import-table"><thead><tr><th scope="col">Data type</th><th scope="col">In backup</th><th scope="col">{result ? "Imported" : "New"}</th></tr></thead>
          <tbody>{(Object.keys(labels) as (keyof typeof labels)[]).map((key) => <tr key={key}><th scope="row">{labels[key]}</th>
            <td className="number">{preview.counts[key].total}</td><td className="number">{(result?.counts ?? preview.counts)[key].new}</td></tr>)}</tbody></table>
        <p className="muted">Allocations move to the pay cycle for each source month’s scheduled payday.</p>
        {(result?.rolloverUpdates ?? preview.rolloverUpdates) > 0 && <p className="muted">
          {result ? "Actual rollover settings were restored for the Calendar comparison." : "This import will restore Actual rollover settings for the Calendar comparison."}
        </p>}
        {preview.roundedAmounts > 0 && <p className="muted">{preview.roundedAmounts} {preview.roundedAmounts === 1 ? "amount" : "amounts"} {result ? (preview.roundedAmounts === 1 ? "was" : "were") : "will be"} rounded to {preview.currencyDecimals === 0 ? "whole units" : `${preview.currencyDecimals} decimal places`}, because Saku’s currency has fewer decimals than Actual’s.</p>}
        {allocationReferences && (allocationReferences.income > 0 || allocationReferences.missingCategory > 0) &&
          <div className="muted">
            <p>{allocationReferences.income} income {allocationReferences.income === 1 ? "allocation" : "allocations"} and {allocationReferences.missingCategory} {allocationReferences.missingCategory === 1 ? "allocation" : "allocations"} with missing categories are included as references.</p>
            {result && <a className="text-link" href="#allocation-references">View imported allocation references</a>}
          </div>}
        {preview.unbalancedSplits > 0 && <p className="import-warning">The backup contains {preview.unbalancedSplits} unbalanced split entries. Review them in the ledger after import.</p>}
        {result ? <p className="form-success" role="status"><CheckCircle2 size={18} /> Import complete</p> : <div className="form-footer">
          <button className="button primary" type="button" disabled={Boolean(busy) || (preview.rolloverUpdates === 0 && Object.values(preview.counts).every(({ new: count }) => count === 0))}
            onClick={() => void upload("commit")}>{busy === "commit" ? "Importing…" : "Import backup"}</button>
        </div>}
      </div>
    </section>}
  </>;
}
