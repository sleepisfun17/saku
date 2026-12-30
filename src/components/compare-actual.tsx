"use client";

import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import type { ActualCompareReport } from "@/db/actualCompare";
import { formatMoney } from "@/domain/money";
import { CustomSelect } from "./custom-select";
import { DateField } from "./date-field";
import { Field } from "./forms";
import { RangeCheckbox, useRowSelection } from "./range-checkbox";

interface CompareActualProps {
  file: File | null;
  accounts: Array<{ id: string; name: string }>;
  currencySymbol: string;
  currencyDecimals: number;
  locale: "en" | "id";
}

function defaultFromDate(): string {
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth() - 3, now.getDate());
  return `${String(target.getFullYear()).padStart(4, "0")}-${String(target.getMonth() + 1).padStart(2, "0")}-${String(target.getDate()).padStart(2, "0")}`;
}

export function CompareActual({ file, accounts, currencySymbol, currencyDecimals, locale }: CompareActualProps) {
  const [accountId, setAccountId] = useState("");
  const [fromDate, setFromDate] = useState(defaultFromDate);
  const [toDate, setToDate] = useState("");
  const [busy, setBusy] = useState<"compare" | "apply" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [appliedCount, setAppliedCount] = useState<number | null>(null);
  const [report, setReport] = useState<ActualCompareReport | null>(null);
  const selectedChanged = useRowSelection();
  const selectedAdd = useRowSelection();
  const selectedDelete = useRowSelection();
  const selectedAssign = useRowSelection();

  const isId = locale === "id";

  function clearSelections() {
    selectedChanged.clear();
    selectedAdd.clear();
    selectedDelete.clear();
    selectedAssign.clear();
  }

  async function runCompare(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy("compare");
    setError(null);
    setAppliedCount(null);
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
    const countToApply = totalSelected;
    setBusy("apply");
    setError(null);
    setAppliedCount(null);
    try {
      const assignItems = report.assignments.differentAmounts
        .filter((d) => selectedAssign.selected.has(d.key))
        .map((d) => ({ cycleId: d.cycleId, categoryId: d.categoryId }));

      const form = new FormData();
      form.set("operation", "apply");
      form.set("file", file);
      form.set("digest", report.digest);
      if (accountId) form.set("accountId", accountId);
      if (fromDate) form.set("fromDate", fromDate);
      if (toDate) form.set("toDate", toDate);
      form.set("selections", JSON.stringify({
        useActualChanged: Array.from(selectedChanged.selected),
        addFromActual: Array.from(selectedAdd.selected),
        deleteFromSaku: Array.from(selectedDelete.selected),
        useActualAssignments: assignItems,
      }));

      const res = await fetch("/api/import/compare", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || (isId ? "Gagal menerapkan." : "Apply failed."));
      setReport(data as ActualCompareReport);
      setAppliedCount(countToApply);
      clearSelections();
    } catch (err) {
      setError(err instanceof Error ? err.message : (isId ? "Gagal menerapkan." : "Apply failed."));
    } finally {
      setBusy(null);
    }
  }

  // Shift-click skips rows that can't be ticked.
  const changedIds = report?.transactions.changed.filter(({ locked }) => !locked).map(({ sakuId }) => sakuId) ?? [];
  const addIds = report?.transactions.onlyInActual.filter(({ accountId: known }) => known).map(({ actualId }) => actualId) ?? [];
  const deleteIds = report?.transactions.onlyInSaku.filter(({ locked }) => !locked).map(({ sakuId }) => sakuId) ?? [];
  const assignIds = report?.assignments.differentAmounts.map(({ key }) => key) ?? [];

  const lockLabels: Record<string, string> = isId
    ? { reconciled: "terekonsiliasi", planned: "rencana kas", schedule: "jadwal berulang", statement: "mutasi bank", utang: "utang" }
    : { reconciled: "reconciled", planned: "planned cash", schedule: "recurring schedule", statement: "bank statement", utang: "loan" };

  const totalSelected = [selectedChanged, selectedAdd, selectedDelete, selectedAssign].reduce((sum, { selected }) => sum + selected.size, 0);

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
          <Field label={isId ? "Akun" : "Account"}>
            <CustomSelect
              ariaLabel={isId ? "Akun" : "Account"}
              value={accountId}
              disabled={Boolean(busy)}
              options={[
                { value: "", label: isId ? "Semua akun" : "All accounts" },
                ...accounts.map((a) => ({ value: a.id, label: a.name })),
              ]}
              onChange={setAccountId}
            />
          </Field>
          <Field label={isId ? "Dari tanggal" : "From date"}>
            <DateField value={fromDate} onChange={setFromDate} disabled={Boolean(busy)} />
          </Field>
          <Field label={isId ? "Sampai tanggal" : "To date"}>
            <DateField value={toDate} onChange={setToDate} disabled={Boolean(busy)} />
          </Field>
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}
        {appliedCount !== null && (
          <p className="form-success" role="status">
            <CheckCircle2 size={17} aria-hidden="true" />
            {isId
              ? `${appliedCount} perubahan berhasil diterapkan.`
              : `Applied ${appliedCount} ${appliedCount === 1 ? "change" : "changes"}.`}
          </p>
        )}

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
                        <RangeCheckbox id={item.sakuId} ids={changedIds} disabled={item.locked} selection={selectedChanged}
                          label={`${isId ? "Pakai Actual" : "Use Actual"}: ${item.accountName}, ${item.date}`} />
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
                        <RangeCheckbox id={item.actualId} ids={addIds} disabled={!item.accountId} selection={selectedAdd}
                          label={`${isId ? "Tambah" : "Add"}: ${item.accountName}, ${item.date}`} />
                      </td>
                      <td>{item.accountName}</td>
                      <td>{item.date}</td>
                      <td>{item.categoryName ?? "—"}</td>
                      <td>{item.payeeName ?? "—"}</td>
                      <td className="number">{formatMoney(item.amount, currencySymbol, currencyDecimals)}</td>
                      <td>{item.possibleDuplicates.length > 0
                        ? (isId
                          ? `${item.possibleDuplicates.length} kemungkinan duplikat`
                          : `${item.possibleDuplicates.length} ${item.possibleDuplicates.length === 1 ? "match" : "matches"}`)
                        : "—"}</td>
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
                        <RangeCheckbox id={item.sakuId} ids={deleteIds} disabled={item.locked} selection={selectedDelete}
                          label={`${isId ? "Hapus" : "Delete"}: ${item.accountName}, ${item.date}`} />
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
                        <RangeCheckbox id={d.key} ids={assignIds} selection={selectedAssign}
                          label={`${isId ? "Pakai Actual" : "Use Actual"}: ${d.categoryName}, ${d.nominalMonth}`} />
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
