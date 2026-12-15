"use client";

import { useState } from "react";
import type { ActualCompareReport } from "@/db/actualCompare";
import { formatMoney } from "@/domain/money";
import { DateField } from "./date-field";

interface CompareActualProps {
  file: File | null;
  accounts: Array<{ id: string; name: string }>;
  currencySymbol: string;
  currencyDecimals: number;
  locale: "en" | "id";
}

function defaultFromDate(): string {
  const d = new Date();
  d.setMonth(d.getMonth() - 3);
  return d.toISOString().slice(0, 10);
}

export function CompareActual({ file, accounts, currencySymbol, currencyDecimals, locale }: CompareActualProps) {
  const [accountId, setAccountId] = useState("");
  const [fromDate, setFromDate] = useState(defaultFromDate);
  const [toDate, setToDate] = useState("");
  const [busy, setBusy] = useState<"compare" | "apply" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ActualCompareReport | null>(null);
  const [selectedChanged, setSelectedChanged] = useState<Set<string>>(new Set());
  const [selectedAdd, setSelectedAdd] = useState<Set<string>>(new Set());
  const [selectedDelete, setSelectedDelete] = useState<Set<string>>(new Set());
  const [selectedAssign, setSelectedAssign] = useState<Set<string>>(new Set());

  const isId = locale === "id";

  function clearSelections() {
    setSelectedChanged(new Set());
    setSelectedAdd(new Set());
    setSelectedDelete(new Set());
    setSelectedAssign(new Set());
  }

  async function runCompare(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy("compare");
    setError(null);
    try {
      const form = new FormData();
      form.set("operation", "compare");
      form.set("file", file);
      if (accountId) form.set("accountId", accountId);
      if (fromDate) form.set("fromDate", fromDate);
      if (toDate) form.set("toDate", toDate);

      const res = await fetch("/api/import/compare", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || (isId ? "Gagal membandingkan." : "Compare failed."));
      setReport(data as ActualCompareReport);
      clearSelections();
    } catch (err) {
      setError(err instanceof Error ? err.message : (isId ? "Gagal membandingkan." : "Compare failed."));
    } finally {
      setBusy(null);
    }
  }

  async function runApply() {
    if (!file || !report) return;
    setBusy("apply");
    setError(null);
    try {
      const assignItems = report.assignments.differentAmounts
        .filter((d) => selectedAssign.has(d.key))
        .map((d) => ({ cycleId: d.cycleId, categoryId: d.categoryId }));

      const form = new FormData();
      form.set("operation", "apply");
      form.set("file", file);
      form.set("digest", report.digest);
      if (accountId) form.set("accountId", accountId);
      if (fromDate) form.set("fromDate", fromDate);
      if (toDate) form.set("toDate", toDate);
      form.set("selections", JSON.stringify({
        useActualChanged: Array.from(selectedChanged),
        addFromActual: Array.from(selectedAdd),
        deleteFromSaku: Array.from(selectedDelete),
        useActualAssignments: assignItems,
      }));

      const res = await fetch("/api/import/compare", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || (isId ? "Gagal menerapkan." : "Apply failed."));
      setReport(data as ActualCompareReport);
      clearSelections();
    } catch (err) {
      setError(err instanceof Error ? err.message : (isId ? "Gagal menerapkan." : "Apply failed."));
    } finally {
      setBusy(null);
    }
  }

  const lockLabels: Record<string, string> = isId
    ? { reconciled: "terekonsiliasi", planned: "rencana kas", schedule: "jadwal berulang", statement: "mutasi bank", utang: "utang" }
    : { reconciled: "reconciled", planned: "planned cash", schedule: "recurring schedule", statement: "bank statement", utang: "loan" };

  const totalSelected = selectedChanged.size + selectedAdd.size + selectedDelete.size + selectedAssign.size;

  return (
    <section id="compare-actual" className="panel import-panel">
      <header className="panel-header">
        <div>
          <h2>{isId ? "Bandingkan dengan Actual" : "Compare with Actual"}</h2>
          <p>
            {isId
              ? "Unggah ZIP Actual untuk melihat perbedaan transaksi dan alokasi tanpa mengubah data Saku."
              : "Upload an Actual ZIP to see transaction and assignment differences without changing Saku data."}
          </p>
        </div>
      </header>

      <form className="panel-body form-stack" onSubmit={runCompare}>
        {!file && (
          <p className="muted">
            {isId ? "Pilih file ZIP Actual di atas terlebih dahulu." : "Choose an Actual Budget ZIP above first."}
          </p>
        )}

        <div className="form-row">
          <label className="field">
            <span>{isId ? "Akun" : "Account"}</span>
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">{isId ? "Semua akun" : "All accounts"}</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{isId ? "Dari tanggal" : "From date"}</span>
            <DateField value={fromDate} onChange={setFromDate} />
          </label>
          <label className="field">
            <span>{isId ? "Sampai tanggal" : "To date"}</span>
            <DateField value={toDate} onChange={setToDate} />
          </label>
        </div>

        {error && <p className="import-warning">{error}</p>}

        <div className="form-footer">
          <button className={report ? "button secondary" : "button primary"} type="submit" disabled={!file || Boolean(busy)}>
            {busy === "compare" ? (isId ? "Membandingkan…" : "Comparing…") : (isId ? "Bandingkan" : "Compare")}
          </button>
          {report && (
            <button className="button primary" type="button" disabled={Boolean(busy) || totalSelected === 0} onClick={runApply}>
              {busy === "apply"
                ? (isId ? "Menerapkan…" : "Applying…")
                : (isId ? `Terapkan (${totalSelected})` : `Apply selected (${totalSelected})`)}
            </button>
          )}
        </div>
      </form>

      {report && (
        <div className="panel-body form-stack">
          <h3>{isId ? "Ringkasan Akun" : "Account Summary"}</h3>
          <div className="table-scroll">
            <table className="import-table">
              <thead>
                <tr>
                  <th>{isId ? "Akun" : "Account"}</th>
                  <th className="number">Saku</th>
                  <th className="number">Actual</th>
                  <th className="number">{isId ? "Perbedaan" : "Differences"}</th>
                </tr>
              </thead>
              <tbody>
                {report.transactions.accounts.map((acc) => (
                  <tr key={acc.accountId}>
                    <td>{acc.accountName}</td>
                    <td className="number">{formatMoney(acc.sakuBalance, currencySymbol, currencyDecimals)}</td>
                    <td className="number">{formatMoney(acc.actualBalance, currencySymbol, currencyDecimals)}</td>
                    <td className="number">{acc.differenceCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3>{isId ? `Berubah (${report.transactions.changed.length})` : `Changed (${report.transactions.changed.length})`}</h3>
          {report.transactions.changed.length === 0 ? (
            <p className="muted">{isId ? "Tidak ada transaksi yang berbeda." : "No changed transactions."}</p>
          ) : (
            <div className="table-scroll">
              <table className="import-table">
                <thead>
                  <tr>
                    <th>{isId ? "Pakai Actual" : "Use Actual"}</th>
                    <th>{isId ? "Akun" : "Account"}</th>
                    <th>{isId ? "Tanggal" : "Date"}</th>
                    <th>{isId ? "Kolom berbeda" : "Changed fields"}</th>
                    <th className="number">Saku</th>
                    <th className="number">Actual</th>
                  </tr>
                </thead>
                <tbody>
                  {report.transactions.changed.map((item) => (
                    <tr key={item.key}>
                      <td>
                        <input
                          type="checkbox"
                          disabled={item.locked}
                          checked={selectedChanged.has(item.sakuId)}
                          onChange={(e) => {
                            const next = new Set(selectedChanged);
                            if (e.target.checked) next.add(item.sakuId);
                            else next.delete(item.sakuId);
                            setSelectedChanged(next);
                          }}
                        />
                      </td>
                      <td>{item.accountName}{item.locked ? ` (${lockLabels[item.lockReason ?? ""] ?? item.lockReason})` : ""}</td>
                      <td>{item.date}</td>
                      <td>{item.changedFields.join(", ")}</td>
                      <td className="number">{formatMoney(item.saku.amount, currencySymbol, currencyDecimals)}</td>
                      <td className="number">{formatMoney(item.actual.amount, currencySymbol, currencyDecimals)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3>{isId ? `Hanya di Actual (${report.transactions.onlyInActual.length})` : `Only in Actual (${report.transactions.onlyInActual.length})`}</h3>
          {report.transactions.onlyInActual.length === 0 ? (
            <p className="muted">{isId ? "Tidak ada." : "None."}</p>
          ) : (
            <div className="table-scroll">
              <table className="import-table">
                <thead>
                  <tr>
                    <th>{isId ? "Tambah" : "Add"}</th>
                    <th>{isId ? "Akun" : "Account"}</th>
                    <th>{isId ? "Tanggal" : "Date"}</th>
                    <th>{isId ? "Kategori" : "Category"}</th>
                    <th>{isId ? "Penerima" : "Payee"}</th>
                    <th className="number">{isId ? "Jumlah" : "Amount"}</th>
                    <th>{isId ? "Duplikat?" : "Possible duplicate"}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.transactions.onlyInActual.map((item) => (
                    <tr key={item.key}>
                      <td>
                        <input
                          type="checkbox"
                          disabled={!item.accountId}
                          checked={selectedAdd.has(item.actualId)}
                          onChange={(e) => {
                            const next = new Set(selectedAdd);
                            if (e.target.checked) next.add(item.actualId);
                            else next.delete(item.actualId);
                            setSelectedAdd(next);
                          }}
                        />
                      </td>
                      <td>{item.accountName}</td>
                      <td>{item.date}</td>
                      <td>{item.categoryName ?? "—"}</td>
                      <td>{item.payeeName ?? "—"}</td>
                      <td className="number">{formatMoney(item.amount, currencySymbol, currencyDecimals)}</td>
                      <td>{item.possibleDuplicates.length > 0 ? `${item.possibleDuplicates.length} match(es)` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3>{isId ? `Hanya di Saku (${report.transactions.onlyInSaku.length})` : `Only in Saku (${report.transactions.onlyInSaku.length})`}</h3>
          {report.transactions.onlyInSaku.length === 0 ? (
            <p className="muted">{isId ? "Tidak ada." : "None."}</p>
          ) : (
            <div className="table-scroll">
              <table className="import-table">
                <thead>
                  <tr>
                    <th>{isId ? "Hapus" : "Delete"}</th>
                    <th>{isId ? "Akun" : "Account"}</th>
                    <th>{isId ? "Tanggal" : "Date"}</th>
                    <th>{isId ? "Kategori" : "Category"}</th>
                    <th className="number">{isId ? "Jumlah" : "Amount"}</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {report.transactions.onlyInSaku.map((item) => (
                    <tr key={item.key}>
                      <td>
                        <input
                          type="checkbox"
                          disabled={item.locked}
                          checked={selectedDelete.has(item.sakuId)}
                          onChange={(e) => {
                            const next = new Set(selectedDelete);
                            if (e.target.checked) next.add(item.sakuId);
                            else next.delete(item.sakuId);
                            setSelectedDelete(next);
                          }}
                        />
                      </td>
                      <td>{item.accountName}</td>
                      <td>{item.date}</td>
                      <td>{item.categoryName ?? "—"}</td>
                      <td className="number">{formatMoney(item.amount, currencySymbol, currencyDecimals)}</td>
                      <td>{item.deletedInActual ? (isId ? "Dihapus di Actual" : "Deleted in Actual") : (isId ? "Lokal Saku" : "Saku only")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3>{isId ? "Alokasi Bulanan" : "Monthly Assignments"}</h3>
          <div className="table-scroll">
            <table className="import-table">
              <thead>
                <tr>
                  <th>{isId ? "Bulan" : "Month"}</th>
                  <th className="number">Saku</th>
                  <th className="number">Actual</th>
                  <th className="number">{isId ? "Selisih" : "Difference"}</th>
                </tr>
              </thead>
              <tbody>
                {report.assignments.monthlyTotals.map((m) => (
                  <tr key={m.nominalMonth}>
                    <td>{m.nominalMonth}</td>
                    <td className="number">{formatMoney(m.sakuTotal, currencySymbol, currencyDecimals)}</td>
                    <td className="number">{formatMoney(m.actualTotal, currencySymbol, currencyDecimals)}</td>
                    <td className="number">{formatMoney(m.difference, currencySymbol, currencyDecimals)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3>{isId ? `Alokasi Berbeda (${report.assignments.differentAmounts.length})` : `Different Assignments (${report.assignments.differentAmounts.length})`}</h3>
          {report.assignments.differentAmounts.length === 0 ? (
            <p className="muted">{isId ? "Semua alokasi cocok." : "All assignments match."}</p>
          ) : (
            <div className="table-scroll">
              <table className="import-table">
                <thead>
                  <tr>
                    <th>{isId ? "Pakai Actual" : "Use Actual"}</th>
                    <th>{isId ? "Bulan" : "Month"}</th>
                    <th>{isId ? "Amplop" : "Envelope"}</th>
                    <th className="number">Saku</th>
                    <th className="number">Actual</th>
                    <th className="number">{isId ? "Selisih" : "Difference"}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.assignments.differentAmounts.map((d) => (
                    <tr key={d.key}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selectedAssign.has(d.key)}
                          onChange={(e) => {
                            const next = new Set(selectedAssign);
                            if (e.target.checked) next.add(d.key);
                            else next.delete(d.key);
                            setSelectedAssign(next);
                          }}
                        />
                      </td>
                      <td>{d.nominalMonth}</td>
                      <td>{d.categoryName}</td>
                      <td className="number">{formatMoney(d.sakuAmount, currencySymbol, currencyDecimals)}</td>
                      <td className="number">{formatMoney(d.actualAmount, currencySymbol, currencyDecimals)}</td>
                      <td className="number">{formatMoney(d.difference, currencySymbol, currencyDecimals)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
