"use client";

import { readUploadResponse } from "./upload-response";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Field } from "./forms";
import { useLocale } from "@/i18n/client";
import { format } from "@/i18n/errors";

export function BackupForm() {
  const router = useRouter();
  const text = useLocale().t.ui;
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<{ digest: string; counts: Record<string, number> }>();
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [restored, setRestored] = useState<{ backupPath: string | null }>();

  async function submit(operation: "preview" | "restore") {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    setRestored(undefined);
    const form = new FormData();
    form.set("backup", file);
    form.set("operation", operation);
    if (preview && operation === "restore") {
      form.set("digest", preview.digest);
      form.set("confirm", confirmation);
    }
    try {
      const response = await fetch("/api/backup", { method: "POST", body: form });
      const result = await readUploadResponse(response, text.backupRequestFailed);
      if (operation === "preview") { setPreview(result); setConfirmation(""); }
      else { setPreview(undefined); setConfirmation(""); setRestored(result); router.refresh(); }
    } catch (failure) { setError(failure instanceof Error ? failure.message : text.restoreFailed); }
    finally { setBusy(false); }
  }

  return <div className="panel-body form-stack">
    <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void submit("preview"); }}>
      <Field label={text.backupFile} hint={text.backupFileHint}><input type="file" accept=".json,application/json" required disabled={busy}
        onChange={(event) => { setFile(event.target.files?.[0]); setPreview(undefined); setError(""); setRestored(undefined); }} /></Field>
      <div className="form-footer"><button className="button secondary" disabled={!file || busy}>{text.previewRestore}</button></div>
    </form>
    {error && <p className="form-error" role="alert">{error}</p>}
    {restored && <p className="form-success" role="status">{text.budgetRestored}{restored.backupPath && ` ${format(text.previousBudgetSaved, { path: restored.backupPath })}`}</p>}
    {preview && <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void submit("restore"); }}>
      <p className="form-error">{text.restoreWarning}</p>
      <dl className="bank-differences">
        <div><dt>{text.backupAccounts}</dt><dd>{preview.counts.accounts}</dd></div>
        <div><dt>{text.backupTransactions}</dt><dd>{preview.counts.transactions}</dd></div>
        <div><dt>{text.backupCycles}</dt><dd>{preview.counts.pay_cycles}</dd></div>
      </dl>
      <Field label={text.typeRestore}><input value={confirmation} required disabled={busy} onChange={(event) => setConfirmation(event.target.value)} /></Field>
      <div className="form-footer"><button className="button primary" disabled={busy || confirmation !== "RESTORE"}>{text.replaceBudget}</button></div>
    </form>}
  </div>;
}
