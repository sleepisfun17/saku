"use client";

import { readUploadResponse } from "./upload-response";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Field } from "./forms";

export function BackupForm() {
  const router = useRouter();
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<{ digest: string; counts: Record<string, number> }>();
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [restored, setRestored] = useState(false);

  async function submit(operation: "preview" | "restore") {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    setRestored(false);
    const form = new FormData();
    form.set("backup", file);
    form.set("operation", operation);
    if (preview && operation === "restore") {
      form.set("digest", preview.digest);
      form.set("confirm", confirmation);
    }
    try {
      const response = await fetch("/api/backup", { method: "POST", body: form });
      const result = await readUploadResponse(response, "The backup request failed.");
      if (operation === "preview") { setPreview(result); setConfirmation(""); }
      else { setPreview(undefined); setConfirmation(""); setRestored(true); router.refresh(); }
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Restore failed."); }
    finally { setBusy(false); }
  }

  return <div className="panel-body form-stack">
    <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void submit("preview"); }}>
      <Field label="Saku backup file" hint="Choose a Saku JSON backup up to 128 MB."><input type="file" accept=".json,application/json" required disabled={busy}
        onChange={(event) => { setFile(event.target.files?.[0]); setPreview(undefined); setError(""); setRestored(false); }} /></Field>
      <div className="form-footer"><button className="button secondary" disabled={!file || busy}>Preview restore</button></div>
    </form>
    {error && <p className="form-error" role="alert">{error}</p>}
    {restored && <p className="form-success" role="status">Budget restored.</p>}
    {preview && <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void submit("restore"); }}>
      <p className="form-error">Restoring will replace your current budget and settings. Download a copy of your current budget first if you want to keep it.</p>
      <dl className="bank-differences">
        <div><dt>Accounts</dt><dd>{preview.counts.accounts}</dd></div>
        <div><dt>Transactions</dt><dd>{preview.counts.transactions}</dd></div>
        <div><dt>Pay cycles</dt><dd>{preview.counts.pay_cycles}</dd></div>
      </dl>
      <Field label="Type RESTORE to confirm"><input value={confirmation} required disabled={busy} onChange={(event) => setConfirmation(event.target.value)} /></Field>
      <div className="form-footer"><button className="button primary" disabled={busy || confirmation !== "RESTORE"}>Replace budget from backup</button></div>
    </form>}
  </div>;
}
