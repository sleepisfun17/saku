"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ResetBudgetMode } from "@/db/resetBudget";

export function ResetBudget({ locale }: { locale: "en" | "id" }) {
  const router = useRouter();
  const isId = locale === "id";
  const [mode, setMode] = useState<ResetBudgetMode>("keep_setup");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function onReset(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      const res = await fetch("/api/budget/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, confirmation }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || (isId ? "Reset gagal." : "Reset failed."));
      setConfirmation("");
      setDone(true);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : (isId ? "Reset gagal." : "Reset failed."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="danger-zone" className="panel">
      <header className="panel-header">
        <div>
          <h2>{isId ? "Zona bahaya · Reset budget" : "Danger zone · Reset this budget"}</h2>
          <p>
            {isId
              ? "Mulai ulang dari awal. Backup otomatis disimpan ke folder backups sebelum data dihapus."
              : "Start fresh. An automatic backup is saved to the backups folder before anything is removed."}
          </p>
        </div>
      </header>
      <form className="panel-body form-stack" onSubmit={onReset}>
        <label className="field">
          <span>{isId ? "Pilihan reset" : "Reset option"}</span>
          <select value={mode} onChange={(e) => setMode(e.target.value as ResetBudgetMode)}>
            <option value="keep_setup">
              {isId
                ? "Simpan setup (hapus transaksi, alokasi, jadwal, utang; simpan akun & kategori)"
                : "Keep my setup (remove transactions, assignments, schedules, loans; keep accounts & categories)"}
            </option>
            <option value="empty">
              {isId
                ? "Kosongkan semua (seperti instalasi baru)"
                : "Empty everything (like a brand-new install)"}
            </option>
          </select>
        </label>

        <label className="field">
          <span>{isId ? "Ketik RESET BUDGET untuk konfirmasi" : "Type RESET BUDGET to confirm"}</span>
          <input
            type="text"
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            placeholder="RESET BUDGET"
            autoComplete="off"
          />
        </label>

        {error && <p className="import-warning">{error}</p>}
        {done && (
          <p className="muted">
            {isId ? "Budget berhasil direset. Backup otomatis sudah disimpan." : "Budget reset complete. Automatic backup saved."}
          </p>
        )}

        <div className="form-footer">
          <button
            className="button secondary"
            type="submit"
            disabled={busy || confirmation !== "RESET BUDGET"}
          >
            {busy ? (isId ? "Mereset…" : "Resetting…") : (isId ? "Reset budget ini" : "Reset this budget")}
          </button>
        </div>
      </form>
    </section>
  );
}
