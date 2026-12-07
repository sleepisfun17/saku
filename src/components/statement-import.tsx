"use client";

import type { AccountPickerGroup } from "@/db/accountSidebar";
import { accountSelectGroups, CustomSelect } from "./custom-select";
import { readUploadResponse } from "./upload-response";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { previewStatement } from "@/db/bankStatement";
import { formatMoney } from "@/domain/money";
import { Field } from "./forms";

type Preview = ReturnType<typeof previewStatement>;

export function StatementImport({ accountGroups, initial }: { accountGroups: AccountPickerGroup[]; initial?: string }) {
  const router = useRouter();
  const [account, setAccount] = useState(initial ?? accountGroups[0]?.accounts[0]?.id ?? "");
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<Preview>();
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const reset = () => { setPreview(undefined); setChoices({}); setError(""); setMessage(""); };

  async function submit(operation: "preview" | "commit") {
    if (!account || !file || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    const form = new FormData();
    form.set("account", account);
    form.set("statement", file);
    form.set("operation", operation);
    if (operation === "commit" && preview) {
      form.set("token", preview.token);
      form.set("choices", JSON.stringify(choices));
    }
    try {
      const response = await fetch("/api/statements", { method: "POST", body: form });
      const result = await readUploadResponse(response, "The statement could not be imported.");
      if (operation === "preview") { setChoices({}); setPreview(result); }
      else {
        setPreview(undefined);
        setMessage(`${result.added} added, ${result.matched} matched, ${result.skipped} skipped.`);
        router.refresh();
      }
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Statement import failed."); }
    finally { setBusy(false); }
  }

  return <section className="panel"><div className="panel-body form-stack">
    <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void submit("preview"); }}>
      <div className="form-grid">
        <Field label="Account"><CustomSelect ariaLabel="Account" value={account} disabled={busy}
          options={[{ value: "", label: "Choose an account" }]}
          groups={accountSelectGroups(accountGroups)}
          onChange={(next) => { setAccount(next); reset(); }} /></Field>
        <Field label="Statement file" hint="CSV, OFX or QFX, up to 2 MB."><input type="file" accept=".csv,.ofx,.qfx" required disabled={busy}
          onChange={(event) => { setFile(event.target.files?.[0]); reset(); }} /></Field>
      </div>
      <div className="form-footer"><button className="button primary" disabled={!account || !file || busy}>Preview statement</button></div>
    </form>
    <p className="muted">CSV uses YYYY-MM-DD dates, a signed Amount column or separate Debit and Credit columns, and optional Payee, Memo and ID columns.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {message && <p className="form-success" role="status">{message}</p>}
    {preview && <>
      <p>Review each proposed match. Matching clears an existing entry and preserves its category and notes.</p>
      {preview.rows.some(({ suggested }) => suggested === "skip") && <p className="muted">Rows set to Skip for now may match an existing entry or an earlier import. Choose Add as new when a row represents a separate transaction.</p>}
      <div className="table-scroll statement-review" role="region" aria-label="Statement preview" tabIndex={0}><table className="forecast-table">
        <thead><tr><th scope="col">Date</th><th scope="col">Payee</th><th scope="col">Amount</th><th scope="col">Import action</th></tr></thead>
        <tbody>{preview.rows.map((row, index) => <tr key={row.key}>
          <td><time dateTime={row.date}>{row.date}</time></td><th scope="row">{row.payee || row.memo || "Unnamed transaction"}</th>
          <td className="number">{formatMoney(row.amount, preview.symbol, preview.decimals)}</td>
          <td>{row.suggested === "imported" ? "Already imported" : <CustomSelect compact ariaLabel={`Import action for row ${index + 1}`} disabled={busy}
            value={choices[row.key] ?? row.suggested}
            options={[
              { value: "skip", label: "Skip for now" },
              { value: "new", label: "Add as new" },
              ...row.candidates.map(({ id, label, status }) => ({ value: id, label: `Match ${label} (${status})` })),
            ]}
            onChange={(next) => setChoices((prior) => ({ ...prior, [row.key]: next }))} />}</td>
        </tr>)}</tbody>
      </table></div>
      <div className="form-footer"><button className="button primary" type="button" disabled={busy} onClick={() => void submit("commit")}>Import statement</button></div>
    </>}
  </div></section>;
}
