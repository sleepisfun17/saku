"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import type { ResetBudgetMode } from "@/db/resetBudget";
import { CustomSelect } from "./custom-select";
import { Field } from "./forms";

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
        <Field label={isId ? "Pilihan reset" : "Reset option"}>
          <CustomSelect
            ariaLabel={isId ? "Pilihan reset" : "Reset option"}
            value={mode}
            disabled={busy}
            options={[
              {
                value: "keep_setup",
                label: isId
                  ? "Simpan setup (hapus transaksi, alokasi, jadwal, utang; simpan akun & kategori)"
                  : "Keep my setup (remove transactions, assignments, schedules, loans; keep accounts & categories)",
              },
              {
                value: "empty",
                label: isId
                  ? "Kosongkan semua (seperti instalasi baru)"
                  : "Empty everything (like a brand-new install)",
              },
            ]}
            onChange={(next) => setMode(next as ResetBudgetMode)}
          />
        </Field>

        <Field label={isId ? "Ketik RESET BUDGET untuk konfirmasi" : "Type RESET BUDGET to confirm"}>
          <input
            type="text"
            value={confirmation}
            disabled={busy}
            onChange={(e) => setConfirmation(e.target.value)}
            placeholder="RESET BUDGET"
            autoComplete="off"
          />
        </Field>

        {error && <p className="form-error" role="alert">{error}</p>}
        {done && (
          <p className="form-success" role="status">
            <CheckCircle2 size={17} aria-hidden="true" />
            {isId ? "Budget berhasil direset. Backup otomatis sudah disimpan." : "Budget reset complete. Automatic backup saved."}
          </p>
        )}

        <div className="form-footer">
          <button
            className="button danger"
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
