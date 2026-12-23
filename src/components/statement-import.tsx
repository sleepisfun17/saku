"use client";

import type { AccountPickerGroup } from "@/db/accountSidebar";
import { accountSelectGroups, CustomSelect } from "./custom-select";
import { readUploadResponse } from "./upload-response";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { previewStatement } from "@/db/bankStatement";
import { formatMoney } from "@/domain/money";
import { useLocale } from "@/i18n/client";
import { fill } from "@/i18n";
import { Field } from "./forms";

type Preview = ReturnType<typeof previewStatement>;

export function StatementImport({ accountGroups, initial }: { accountGroups: AccountPickerGroup[]; initial?: string }) {
  const router = useRouter();
  const { locale, t, formatDate } = useLocale();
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
      const result = await readUploadResponse(response, t.ui.statementFailed);
      if (operation === "preview") { setChoices({}); setPreview(result); }
      else {
        setPreview(undefined);
        setMessage(fill(t.ui.statementSummary, result));
        router.refresh();
      }
    } catch (failure) { setError(failure instanceof Error ? failure.message : t.ui.statementImportFailed); }
    finally { setBusy(false); }
  }

  return <section className="panel"><div className="panel-body form-stack">
    <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void submit("preview"); }}>
      <div className="form-grid">
        <Field label={t.common.account}><CustomSelect ariaLabel={t.common.account} value={account} disabled={busy}
          options={[{ value: "", label: t.common.chooseAccount }]}
          groups={accountSelectGroups(accountGroups)}
          onChange={(next) => { setAccount(next); reset(); }} /></Field>
        <Field label={t.imports.statementFile} hint="CSV, OFX, QFX (max 2 MB)"><input type="file" accept=".csv,.ofx,.qfx" required disabled={busy}
          onChange={(event) => { setFile(event.target.files?.[0]); reset(); }} /></Field>
      </div>
      <div className="form-footer"><button className="button primary" disabled={!account || !file || busy}>{t.imports.previewBtn}</button></div>
    </form>
    <p className="muted">{locale === "id"
      ? "CSV memerlukan kolom Tanggal serta kolom Jumlah, atau Debit dan Kredit terpisah. Kolom Keterangan, Memo, dan ID opsional. Ekspor asli dari banyak bank bisa langsung dipakai."
      : "CSV needs a Date column and either an Amount column or separate Debit and Credit columns. Payee, Memo and ID columns are optional. Exports from many banks work as downloaded."}</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {message && <p className="form-success" role="status">{message}</p>}
    {preview && <>
      <p>{locale === "id"
        ? "Periksa usulan pencocokan. Pencocokan akan menandai transaksi sebagai kliring sambil mempertahankan kategori dan catatannya."
        : "Review each proposed match. Matching clears an existing entry and preserves its category and notes."}</p>
      {preview.rows.some(({ suggested }) => suggested === "skip") && <p className="muted">{locale === "id"
        ? "Baris 'Lewati dulu' mungkin cocok dengan entri yang sudah ada atau impor sebelumnya."
        : "Rows set to Skip for now may match an existing entry or an earlier import. Choose Add as new when a row represents a separate transaction."}</p>}
      <div className="table-scroll statement-review" role="region" aria-label={t.imports.previewBtn} tabIndex={0}><table className="forecast-table">
        <thead><tr><th scope="col">{t.common.date}</th><th scope="col">{t.common.payee}</th><th scope="col">{t.common.amount}</th><th scope="col">{locale === "id" ? "Aksi impor" : "Import action"}</th></tr></thead>
        <tbody>{preview.rows.map((row, index) => <tr key={row.key}>
          <td><time dateTime={row.date}>{formatDate(row.date)}</time></td><th scope="row">{row.payee || row.memo || t.ui.unnamedTransaction}</th>
          <td className="number">{formatMoney(row.amount, preview.symbol, preview.decimals)}</td>
          <td>{row.suggested === "imported" ? t.imports.alreadyImported : <CustomSelect compact ariaLabel={fill(t.ui.importActionRow, { index: index + 1 })} disabled={busy}
            value={choices[row.key] ?? row.suggested}
            options={[
              { value: "skip", label: t.imports.skipNow },
              { value: "new", label: t.imports.addAsNew },
              ...row.candidates.map(({ id, label, status }) => ({ value: id, label: `${label} (${t.ledger[status as "uncleared" | "cleared" | "reconciled"] ?? status})` })),
            ]}
            onChange={(next) => setChoices((prior) => ({ ...prior, [row.key]: next }))} />}</td>
        </tr>)}</tbody>
      </table></div>
      <div className="form-footer"><button className="button primary" type="button" disabled={busy} onClick={() => void submit("commit")}>{t.imports.importBtn}</button></div>
    </>}
  </div></section>;
}
